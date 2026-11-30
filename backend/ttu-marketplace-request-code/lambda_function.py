
import json
import os
import re
import time
import hmac
import hashlib
import secrets
import boto3
from botocore.exceptions import ClientError

ses = boto3.client("ses")
dynamodb = boto3.resource("dynamodb")


def response(status, message):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps({"message": message})
    }


def lambda_handler(event, context):
    body = event

    if isinstance(event.get("body"), str):
        try:
            body = json.loads(event["body"])
        except json.JSONDecodeError:
            return response(400, "Invalid JSON")

    email = body.get("email", "")

    if not isinstance(email, str):
        return response(400, "Enter a valid TTU email address")

    email = email.strip().lower()

    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email): #Remember to put back .edu
        return response(400, "Use a valid @ttu.edu email address")

    sender = os.environ["SENDER_EMAIL"]
    secret = os.environ["CODE_SECRET"]
    table = dynamodb.Table(os.environ["TABLE_NAME"])

    # Three requests per email per 15-minute time window.
    now = int(time.time())
    window = now // 900
    rate_key = f"RATE#{email}#{window}"

    try:
        table.update_item(
            Key={"email": rate_key},
            UpdateExpression=(
                "SET request_count = if_not_exists(request_count, :zero) + :one, "
                "expires_at = :expiry"
            ),
            ConditionExpression=(
                "attribute_not_exists(request_count) OR request_count < :maximum"
            ),
            ExpressionAttributeValues={
                ":zero": 0,
                ":one": 1,
                ":maximum": 3,
                ":expiry": now + 3600
            }
        )
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return response(
                429,
                "Too many code requests. Try again in the next time window."
            )
        print(f"Rate-limit error: {type(e).__name__}: {e}")
        raise

    code = f"{secrets.randbelow(1000000):06d}"
    expires_at = now + 600

    code_hash = hmac.new(
        secret.encode(),
        f"{email}:{code}".encode(),
        hashlib.sha256
    ).hexdigest()

    # Save the code before sending the email.
    table.put_item(Item={
        "email": email,
        "code_hash": code_hash,
        "expires_at": expires_at,
        "attempts": 0
    })

    try:
        ses.send_email(
            Source=sender,
            Destination={"ToAddresses": [email]},
            Message={
                "Subject": {
                    "Data": "Your TTU Marketplace verification code"
                },
                "Body": {
                    "Text": {
                        "Data": (
                            f"Your verification code is {code}.\n\n"
                            "It expires in 10 minutes. "
                            "If you didn't request it, ignore this email."
                        )
                    }
                }
            }
        )
        return response(
            200,
            "Verification code sent if the recipient is eligible."
        )

    except Exception as e:
        print(f"Email error: {type(e).__name__}: {e}")
        # Remove the saved code if sending failed.
        table.delete_item(
            Key={"email": email},
            ConditionExpression="code_hash = :hash",
            ExpressionAttributeValues={":hash": code_hash}
        )
        raise
