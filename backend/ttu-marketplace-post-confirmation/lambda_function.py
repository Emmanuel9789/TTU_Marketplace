"""Cognito Post Confirmation trigger; not an API Gateway integration."""
import os
import re
import uuid
import boto3
from profile_provisioning import initialize_profile

table = boto3.resource("dynamodb").Table(os.environ["PROFILE_TABLE_NAME"])

def lambda_handler(event, context):
    if event.get("userPoolId") != os.environ["EXPECTED_USER_POOL_ID"]:
        raise ValueError("Unexpected user pool.")
    # Do not create profiles during password recovery.
    if event.get("triggerSource") != "PostConfirmation_ConfirmSignUp":
        return event
    attributes = event.get("request", {}).get("userAttributes", {})
    sub = attributes.get("sub", "")
    email = attributes.get("email", "")
    if (not isinstance(sub, str) or str(uuid.UUID(sub)) != sub
            or not isinstance(email, str)
            or not re.fullmatch(r"[^@\s]+@ttu\.edu", email, flags=re.I)
            or attributes.get("email_verified") not in ("true", True)):
        raise ValueError("A verified TTU email is required.")
    if not initialize_profile(table, sub, email.lower()):
        raise RuntimeError("Profile initialization was not completed.")
    return event
