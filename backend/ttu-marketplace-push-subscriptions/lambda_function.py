import os
import json
import time
import re
import base64
import hashlib
import logging
from urllib.parse import urlsplit
from functools import lru_cache

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from ttu_membership import require_member, MembershipError, failure

db = boto3.resource("dynamodb")

subscriptions = db.Table(os.environ["PUSH_TABLE_NAME"])
admin = db.Table(os.environ["ADMIN_TABLE_NAME"])

ssm = boto3.client("ssm")


class RequestError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def response(status, data):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps(data)
    }


@lru_cache(maxsize=1)
def public_key():
    result = ssm.get_parameter(
        Name=os.environ["VAPID_PUBLIC_PARAMETER"]
    )
    return result["Parameter"]["Value"]


def check_account(user_id):
    row = admin.get_item(
        Key={
            "pk": "USER#" + user_id,
            "sk": "STATE"
        },
        ConsistentRead=True
    ).get("Item", {})

    if row.get("suspended") and (
        not row.get("until")
        or row["until"] > int(time.time())
    ):
        raise RequestError(403, "Account suspended.")


def rate_limit(user_id):
    stamp = int(time.time())

    try:
        subscriptions.update_item(
            Key={
                "endpoint_hash":
                    f"RATE#{user_id}#{stamp // 60}"
            },
            UpdateExpression=(
                "SET expires_at = :expiry ADD #hits :one"
            ),
            ConditionExpression=(
                "attribute_not_exists(#hits) OR #hits < :limit"
            ),
            ExpressionAttributeNames={
                "#hits": "hits"
            },
            ExpressionAttributeValues={
                ":expiry": stamp + 120,
                ":one": 1,
                ":limit": 12
            }
        )

    except ClientError as error:
        if error.response["Error"]["Code"] == (
            "ConditionalCheckFailedException"
        ):
            raise RequestError(
                429, "Too many requests. Try again later."
            )
        raise


def valid_endpoint(endpoint):
    if (
        not isinstance(endpoint, str)
        or len(endpoint) > 2048
        or not re.fullmatch(r"[!-~]+", endpoint)
    ):
        return False

    try:
        url = urlsplit(endpoint)

        if (
            url.scheme != "https"
            or url.netloc != url.hostname
            or url.query
            or url.fragment
        ):
            return False

        patterns = {
            "fcm.googleapis.com":
                r"/(?:fcm/send|wp)/[A-Za-z0-9_.:=\-]+",

            "updates.push.services.mozilla.com":
                r"/wpush/v[12]/[A-Za-z0-9_.:=\-]+",

            "web.push.apple.com":
                r"/[A-Za-z0-9_.:=\-]+"
        }

        pattern = patterns.get(url.hostname)

        return bool(
            pattern and re.fullmatch(pattern, url.path)
        )

    except ValueError:
        return False


def validate_key(value, expected_length):
    if (
        not isinstance(value, str)
        or not re.fullmatch(
            r"[A-Za-z0-9_-]+={0,2}", value
        )
        or len(value) > 128
    ):
        raise RequestError(400, "Invalid subscription key.")

    try:
        raw = base64.urlsafe_b64decode(value + "===")

        if len(raw) != expected_length:
            raise ValueError()

        if expected_length == 65 and raw[0] != 4:
            raise ValueError()

        normalized = (
            base64.urlsafe_b64encode(raw)
            .decode("ascii").rstrip("=")
        )

        if normalized != value.rstrip("="):
            raise ValueError()

        return normalized

    except (ValueError, TypeError):
        raise RequestError(400, "Invalid subscription key.")


def register_subscription(user_id, body):
    stamp = time.time_ns() // 1_000_000

    endpoint = body.get("endpoint")
    keys = body.get("keys")

    if not valid_endpoint(endpoint):
        raise RequestError(
            400, "Unsupported browser push endpoint."
        )

    if not isinstance(keys, dict):
        raise RequestError(400, "Invalid subscription.")

    p256dh = validate_key(keys.get("p256dh"), 65)
    auth = validate_key(keys.get("auth"), 16)

    endpoint_hash = hashlib.sha256(
        endpoint.encode("utf-8")
    ).hexdigest()

    existing = subscriptions.get_item(
        Key={"endpoint_hash": endpoint_hash},
        ConsistentRead=True
    ).get("Item")

    if existing and existing.get("user_id") != user_id:
        raise RequestError(
            409, "This device already has a subscription."
        )

    if not existing:
        count = subscriptions.query(
            IndexName="user-id-index",
            KeyConditionExpression=Key("user_id").eq(user_id),
            Select="COUNT",
            Limit=8
        )["Count"]

        if count >= 8:
            raise RequestError(
                409, "Device subscription limit reached."
            )

    try:
        subscriptions.put_item(
            Item={
                "endpoint_hash": endpoint_hash,
                "user_id": user_id,
                "endpoint": endpoint,
                "p256dh": p256dh,
                "auth": auth,
                "updated_at": stamp // 1000,
                "updated_at_ms": stamp
            },
            ConditionExpression=(
                "attribute_not_exists(endpoint_hash) "
                "OR user_id = :user"
            ),
            ExpressionAttributeValues={
                ":user": user_id
            }
        )

    except ClientError as error:
        if error.response["Error"]["Code"] == (
            "ConditionalCheckFailedException"
        ):
            raise RequestError(
                409, "This device already has a subscription."
            )
        raise

    return response(200, {
        "subscribed": True,
        "id": endpoint_hash
    })


def revocation_time(user_id):
    item = subscriptions.get_item(
        Key={
            "endpoint_hash": f"REVOKE#{user_id}"
        },
        ConsistentRead=True
    ).get("Item", {})

    return int(item.get("revoked_at_ms", 0))


def revoke_subscriptions(user_id):
    cutoff = time.time_ns() // 1_000_000

    try:
        subscriptions.update_item(
            Key={
                "endpoint_hash": f"REVOKE#{user_id}"
            },
            UpdateExpression="SET revoked_at_ms = :cutoff",
            ConditionExpression=(
                "attribute_not_exists(revoked_at_ms) "
                "OR revoked_at_ms < :cutoff"
            ),
            ExpressionAttributeValues={
                ":cutoff": cutoff
            }
        )

    except ClientError as error:
        if error.response["Error"]["Code"] != (
            "ConditionalCheckFailedException"
        ):
            raise

        cutoff = revocation_time(user_id)

    query = {
        "IndexName": "user-id-index",
        "KeyConditionExpression": Key("user_id").eq(user_id)
    }

    while True:
        result = subscriptions.query(**query)

        for item in result.get("Items", []):
            try:
                subscriptions.delete_item(
                    Key={
                        "endpoint_hash": item["endpoint_hash"]
                    },
                    ConditionExpression=(
                        "user_id = :user AND "
                        "(attribute_not_exists(updated_at_ms) "
                        "OR updated_at_ms <= :cutoff)"
                    ),
                    ExpressionAttributeValues={
                        ":user": user_id,
                        ":cutoff": cutoff
                    }
                )

            except ClientError as error:
                if error.response["Error"]["Code"] != (
                    "ConditionalCheckFailedException"
                ):
                    raise

        if not result.get("LastEvaluatedKey"):
            break

        query["ExclusiveStartKey"] = result["LastEvaluatedKey"]

    return response(200, {
        "revoked": True
    })


def lambda_handler(event, context):
    try:
        identity = require_member(event)
        user_id = identity["sub"]

        route = event.get("routeKey", "")

        if route not in (
            "DELETE /push/subscriptions/{id}",
            "DELETE /push/subscriptions"
        ):
            check_account(user_id)

        if route == "GET /push/public-key":
            return response(200, {
                "publicKey": public_key()
            })

        if route == "DELETE /push/subscriptions":
            return revoke_subscriptions(user_id)

        if route == "PUT /push/subscriptions":
            rate_limit(user_id)

            raw = event.get("body") or "{}"

            if (
                not isinstance(raw, str)
                or len(raw) > 8192
                or event.get("isBase64Encoded")
            ):
                raise RequestError(400, "Invalid request.")

            body = json.loads(raw)

            if not isinstance(body, dict):
                raise RequestError(400, "Invalid request.")

            return register_subscription(user_id, body)

        if route in (
            "GET /push/subscriptions/{id}",
            "DELETE /push/subscriptions/{id}"
        ):
            subscription_id = (
                event.get("pathParameters") or {}
            ).get("id", "")

            if not re.fullmatch(
                r"[0-9a-f]{64}", subscription_id
            ):
                raise RequestError(
                    400, "Invalid subscription ID."
                )

            if route.startswith("GET"):
                item = subscriptions.get_item(
                    Key={"endpoint_hash": subscription_id},
                    ConsistentRead=True
                ).get("Item", {})

                updated = int(item.get(
                    "updated_at_ms",
                    int(item.get("updated_at", 0)) * 1000
                ))

                return response(200, {
                    "subscribed": (
                        item.get("user_id") == user_id
                        and updated > revocation_time(user_id)
                    )
                })

            rate_limit(user_id)

            try:
                subscriptions.delete_item(
                    Key={
                        "endpoint_hash": subscription_id
                    },
                    ConditionExpression="user_id = :user",
                    ExpressionAttributeValues={
                        ":user": user_id
                    }
                )

            except ClientError as error:
                if error.response["Error"]["Code"] != (
                    "ConditionalCheckFailedException"
                ):
                    raise

            return response(200, {
                "subscribed": False
            })

        return response(404, {
            "message": "Route not found."
        })

    except MembershipError as error:
        return failure(error)

    except RequestError as error:
        return response(error.status, {
            "message": error.message
        })

    except (ValueError, TypeError):
        return response(400, {
            "message": "Invalid request."
        })

    except Exception as error:
        logging.error(
            "Push subscription failed: %s",
            type(error).__name__
        )

        return response(500, {
            "message": "Push notifications unavailable."
        })