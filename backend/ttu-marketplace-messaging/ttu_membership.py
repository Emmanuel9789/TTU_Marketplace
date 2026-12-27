"""Current Cognito membership check for authenticated API Gateway routes.

The API Gateway JWT authorizer must remain attached to protected routes.
Cognito GetUser then verifies that this access token still represents the
same identity and that its current email belongs to TTU and is verified.
No cache: email membership changes take effect on the next API request.
"""
import json
import re
import uuid
import boto3
from botocore.exceptions import ClientError, BotoCoreError
from botocore.config import Config

EXPECTED_ISSUER = "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_5jejAnhw1"
EXPECTED_CLIENT = "46t2doea9l0or8mbi8abo7r52n"
client = boto3.client("cognito-idp", region_name="us-east-1",
    config=Config(connect_timeout=2, read_timeout=3,
                  retries={"total_max_attempts": 1, "mode": "standard"}))

class MembershipError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message

def failure(error):
    return {"statusCode": error.status,
            "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps({"message": error.message})}

def verified_ttu_attributes(user):
    attributes = {a["Name"]: a["Value"] for a in user.get("UserAttributes", [])}
    email = attributes.get("email", "")
    sub = attributes.get("sub", "")
    try:
        if not isinstance(sub, str) or str(uuid.UUID(sub)) != sub:
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise MembershipError(401, "Please sign in again.")
    if not isinstance(email, str) or not re.fullmatch(r"[^@\s]+@ttu\.edu", email, flags=re.I) or attributes.get("email_verified") != "true":
        raise MembershipError(403, "A verified TTU email address is required.")
    return {"sub": sub, "email": email.lower()}

def bearer(event):
    values = [value for key, value in (event.get("headers") or {}).items()
              if key.lower() == "authorization"]
    if len(values) != 1 or not isinstance(values[0], str):
        raise MembershipError(401, "Please sign in again.")
    parts = values[0].split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise MembershipError(401, "Please sign in again.")
    return parts[1]

def require_member(event):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    if (claims.get("iss") != EXPECTED_ISSUER or claims.get("client_id") != EXPECTED_CLIENT
            or claims.get("token_use") != "access" or not claims.get("sub")):
        raise MembershipError(401, "Please sign in again.")
    token = bearer(event)
    try:
        user = client.get_user(AccessToken=token)
    except ClientError as error:
        code = error.response.get("Error", {}).get("Code")
        if code in ("NotAuthorizedException", "UserNotFoundException", "UserNotConfirmedException", "PasswordResetRequiredException"):
            raise MembershipError(401, "Please sign in again.") from None
        if code == "TooManyRequestsException":
            raise MembershipError(429, "Please wait a moment and try again.") from None
        raise MembershipError(503, "Membership verification is temporarily unavailable.") from None
    except BotoCoreError:
        raise MembershipError(503, "Membership verification is temporarily unavailable.") from None
    identity = verified_ttu_attributes(user)
    if identity["sub"] != claims["sub"]:
        raise MembershipError(401, "Please sign in again.")
    return {**identity, "live": user}
