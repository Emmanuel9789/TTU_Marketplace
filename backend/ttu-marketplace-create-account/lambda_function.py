
import base64
import hashlib
import json
import os
import time
import uuid

import boto3
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb")
cognito = boto3.client("cognito-idp")


def response(status_code, message, **extra):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": os.environ.get(
                "ALLOWED_ORIGIN",
                "http://127.0.0.1:5500"
            ),
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "POST,OPTIONS"
        },
        "body": json.dumps({
            "message": message,
            **extra
        })
    }


def reset_ticket(table, ticket_hash, claim_id):
    table.update_item(
        Key={"ticket_hash": ticket_hash},
        UpdateExpression=(
            "SET #status = :pending "
            "REMOVE claim_id, processing_started_at"
        ),
        ConditionExpression="claim_id = :claim_id",
        ExpressionAttributeNames={
            "#status": "status"
        },
        ExpressionAttributeValues={
            ":pending": "PENDING",
            ":claim_id": claim_id
        }
    )


def lambda_handler(event, context):
    method = (
        event.get("requestContext", {})
        .get("http", {})
        .get("method")
    )

    if method == "OPTIONS":
        return response(200, "OK")

    ticket_hash = None
    claim_id = None
    registration_table = None
    profile_table = None
    cognito_username = None
    user_created = False
    profile_created = False

    try:
        raw_body = event.get("body", event)

        if event.get("isBase64Encoded") and isinstance(raw_body, str):
            raw_body = base64.b64decode(raw_body).decode("utf-8")

        if isinstance(raw_body, str):
            body = json.loads(raw_body)
        elif isinstance(raw_body, dict):
            body = raw_body
        else:
            return response(400, "Invalid request body")

        registration_ticket = body.get("registrationTicket")
        password = body.get("password")

        if (
            not isinstance(registration_ticket, str)
            or not registration_ticket
            or len(registration_ticket) > 500
        ):
            return response(400, "A valid registration ticket is required")

        if not isinstance(password, str) or len(password) < 8:
            return response(400, "Password must contain at least 8 characters")

        if len(password) > 256:
            return response(400, "Password is too long")

        user_pool_id = os.environ["USER_POOL_ID"]
        registration_table_name = os.environ["REGISTRATION_TABLE_NAME"]
        profile_table_name = os.environ["PROFILE_TABLE_NAME"]

        registration_table = dynamodb.Table(registration_table_name)
        profile_table = dynamodb.Table(profile_table_name)

        ticket_hash = hashlib.sha256(
            registration_ticket.encode("utf-8")
        ).hexdigest()

        claim_id = str(uuid.uuid4())
        now = int(time.time())

        try:
            claimed_ticket = registration_table.update_item(
                Key={"ticket_hash": ticket_hash},
                UpdateExpression=(
                    "SET #status = :processing, "
                    "claim_id = :claim_id, "
                    "processing_started_at = :now"
                ),
                ConditionExpression=(
                    "attribute_exists(ticket_hash) "
                    "AND expires_at > :now "
                    "AND attribute_not_exists(consumed_at) "
                    "AND (attribute_not_exists(#status) OR #status = :pending)"
                ),
                ExpressionAttributeNames={
                    "#status": "status"
                },
                ExpressionAttributeValues={
                    ":processing": "PROCESSING",
                    ":pending": "PENDING",
                    ":claim_id": claim_id,
                    ":now": now
                },
                ReturnValues="ALL_OLD"
            )

            ticket_data = claimed_ticket.get("Attributes", {})

        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return response(
                    400,
                    "Registration ticket is invalid, expired, or already used."
                )
            raise

        email = ticket_data.get("email")

        if not isinstance(email, str):
            reset_ticket(registration_table, ticket_hash, claim_id)
            return response(400, "Registration ticket has no valid email")

        email = email.strip().lower()

        if email.count("@") != 1 or not email.endswith("@ttu.edu"):
            reset_ticket(registration_table, ticket_hash, claim_id)
            return response(403, "Use your verified @ttu.edu email address")

        cognito_username = email

        try:
            cognito_result = cognito.admin_create_user(
                UserPoolId=user_pool_id,
                Username=cognito_username,
                UserAttributes=[
                    {
                        "Name": "email",
                        "Value": email
                    },
                    {
                        "Name": "email_verified",
                        "Value": "true"
                    }
                ],
                MessageAction="SUPPRESS"
            )

            user_created = True

        except ClientError as error:
            if error.response["Error"]["Code"] == "UsernameExistsException":
                reset_ticket(registration_table, ticket_hash, claim_id)
                return response(
                    409,
                    "An account with this email already exists. Please log in instead."
                )
            raise

        user_attributes = cognito_result["User"].get("Attributes", [])

        user_id = next(
            (
                attribute["Value"]
                for attribute in user_attributes
                if attribute["Name"] == "sub"
            ),
            None
        )

        if not user_id:
            raise RuntimeError("Cognito did not return a user ID")

        cognito.admin_set_user_password(
            UserPoolId=user_pool_id,
            Username=cognito_username,
            Password=password,
            Permanent=True
        )

        profile_table.put_item(
            Item={
                "user_id": user_id,
                "email": email,
                "account_status": "ACTIVE",
                "profile_completed": False,
                "created_at": now,
                "updated_at": now
            },
            ConditionExpression="attribute_not_exists(user_id)"
        )

        profile_created = True

        registration_table.update_item(
            Key={"ticket_hash": ticket_hash},
            UpdateExpression=(
                "SET #status = :consumed, "
                "consumed_at = :now "
                "REMOVE claim_id, processing_started_at"
            ),
            ConditionExpression="claim_id = :claim_id",
            ExpressionAttributeNames={
                "#status": "status"
            },
            ExpressionAttributeValues={
                ":consumed": "CONSUMED",
                ":now": int(time.time()),
                ":claim_id": claim_id
            }
        )

        return response(
            201,
            "Your TTU Marketplace account was created successfully.",
            accountCreated=True
        )

    except Exception as error:
        print(
            f"Account creation failed: {type(error).__name__}: {error}"
        )

        rollback_succeeded = True

        if profile_created:
            try:
                profile_table.delete_item(
                    Key={"user_id": user_id}
                )
            except Exception as rollback_error:
                rollback_succeeded = False
                print(
                    "PROFILE ROLLBACK FAILED: "
                    f"{type(rollback_error).__name__}: {rollback_error}"
                )

        if user_created:
            try:
                cognito.admin_delete_user(
                    UserPoolId=os.environ["USER_POOL_ID"],
                    Username=cognito_username
                )
            except Exception as rollback_error:
                rollback_succeeded = False
                print(
                    "COGNITO ROLLBACK FAILED: "
                    f"{type(rollback_error).__name__}: {rollback_error}"
                )

        if (
            rollback_succeeded
            and registration_table is not None
            and ticket_hash is not None
            and claim_id is not None
        ):
            try:
                reset_ticket(
                    registration_table,
                    ticket_hash,
                    claim_id
                )
            except Exception as rollback_error:
                print(
                    "TICKET RESET FAILED: "
                    f"{type(rollback_error).__name__}: {rollback_error}"
                )

        return response(
            500,
            "We could not finish creating your account. Please try again or contact support."
        )
