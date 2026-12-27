"""Idempotent profile initialization. Never replaces an existing record."""
import time
from botocore.exceptions import ClientError

def initialize_profile(table, user_id, email):
    now = int(time.time())
    item = dict(user_id=user_id, email=email, account_status="ACTIVE",
                profile_completed=False, created_at=now, updated_at=now)
    try:
        table.put_item(Item=item, ConditionExpression="attribute_not_exists(user_id)")
        return item
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        return table.get_item(Key={"user_id": user_id}, ConsistentRead=True).get("Item")
