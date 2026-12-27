"""Reject registrations outside the exact @ttu.edu domain."""
import re

def lambda_handler(event, context):
    attributes = event.get("request", {}).get("userAttributes", {})
    email = attributes.get("email", "")
    if not isinstance(email, str) or not re.fullmatch(r"[^@\s]+@ttu\.edu", email, flags=re.I):
        raise ValueError("Only Texas Tech University (@ttu.edu) email addresses are allowed.")
    # Do not auto-confirm or auto-verify: Cognito sends the verification code.
    return event
