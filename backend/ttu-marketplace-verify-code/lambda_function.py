import base64
import hashlib
import json
import os
import secrets
import time

import boto3
import firebase_admin
from firebase_admin import auth, credentials
from botocore.exceptions import ClientError

ssm = boto3.client("ssm")
dynamodb = boto3.resource("dynamodb")

_firebase_app = None


def response(status_code, message, **extra):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": os.environ.get(
                "ALLOWED_ORIGIN", "http://127.0.0.1:5500"
            ),
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "POST,OPTIONS"
        },
        "body": json.dumps({"message": message, **extra})
    }


def get_firebase_app():
    global _firebase_app

    if _firebase_app is not None:
        return _firebase_app

    secret_name = os.environ["FIREBASE_SECRET_NAME"]
    expected_project_id = os.environ["FIREBASE_PROJECT_ID"]

    result = ssm.get_parameter(
        Name=secret_name,
        WithDecryption=True
    )
    service_account_info = json.loads(result["Parameter"]["Value"])

    if service_account_info.get("project_id") != expected_project_id:
        raise RuntimeError("Firebase service account project does not match configuration")

    try:
        _firebase_app = firebase_admin.get_app()
    except ValueError:
        firebase_credential = credentials.Certificate(service_account_info)
        _firebase_app = firebase_admin.initialize_app(
            firebase_credential,
            {"projectId": expected_project_id}
        )

    return _firebase_app


def lambda_handler(event, context):
    method = event.get("requestContext", {}).get("http", {}).get("method")

    if method == "OPTIONS":
        return response(200, "OK")

    try:
        raw_body = event.get("body", event)

        if event.get("isBase64Encoded") and isinstance(raw_body, str):
            raw_body = base64.b64decode(raw_body).decode("utf-8")

        try:
            if isinstance(raw_body, str):
                body = json.loads(raw_body)
            elif isinstance(raw_body, dict):
                body = raw_body
            else:
                return response(400, "Invalid request body")
        except (json.JSONDecodeError, UnicodeDecodeError):
            return response(400, "Invalid request body")

        firebase_id_token = body.get("firebaseIdToken")

        if not isinstance(firebase_id_token, str) or not firebase_id_token:
            return response(400, "Firebase ID token is required")

        if len(firebase_id_token) > 10000:
            return response(400, "Invalid Firebase ID token")

        project_id = os.environ["FIREBASE_PROJECT_ID"]
        app = get_firebase_app()

        try:
            decoded_token = auth.verify_id_token(
                firebase_id_token,
                app=app
            )
        except Exception as error:
            print(f"Firebase token verification failed: {type(error).__name__}")
            return response(401, "Invalid or expired Firebase sign-in. Please verify your email again.")

        if decoded_token.get("aud") != project_id:
            return response(401, "Invalid Firebase sign-in")

        if decoded_token.get("email_verified") is not True:
            return response(403, "Please verify your TTU email address first")

        email = decoded_token.get("email")
        if not isinstance(email, str):
            return response(403, "A verified TTU email address is required")

        email = email.strip().lower()
        if not email or email.rsplit("@", 1)[-1] != "ttu.edu" or "@" not in email:
            return response(403, "Use your @ttu.edu email address")

        table_name = os.environ["REGISTRATION_TABLE_NAME"]
        tickets = dynamodb.Table(table_name)

        now = int(time.time())
        expires_at = now + 600

        # Retry in the extremely unlikely event of a ticket-hash collision.
        for _ in range(3):
            ticket = secrets.token_urlsafe(32)
            ticket_hash = hashlib.sha256(ticket.encode("utf-8")).hexdigest()

            try:
                tickets.put_item(
                    Item={
                        "ticket_hash": ticket_hash,
                        "email": email,
                        "created_at": now,
                        "expires_at": expires_at
                    },
                    ConditionExpression="attribute_not_exists(ticket_hash)"
                )
                return response(
                    200,
                    "TTU email verified successfully",
                    registrationTicket=ticket,
                    expiresAt=expires_at
                )
            except ClientError as error:
                if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
                    raise

        raise RuntimeError("Could not generate a unique registration ticket")

    except (TypeError, AttributeError):
        return response(400, "Invalid request")
    except KeyError as error:
        print(f"Missing Lambda configuration: {error}")
        return response(500, "Server configuration error")
    except Exception as error:
        print(f"ERROR: {type(error).__name__}: {error}")
        return response(500, "Internal server error")

