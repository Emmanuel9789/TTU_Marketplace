from ttu_membership import require_member, MembershipError, failure, verified_ttu_attributes
from profile_provisioning import initialize_profile
import base64
import json
import os
import re
import uuid
import io
from PIL import Image
from datetime import datetime, timezone
from botocore.config import Config

import boto3
from botocore.exceptions import ClientError
from boto3.dynamodb.types import TypeSerializer

import os as _moderation_os
import time as _moderation_time
import json as _moderation_json
import boto3 as _moderation_boto3
_moderation_table = _moderation_boto3.resource('dynamodb').Table(_moderation_os.environ['ADMIN_TABLE_NAME'])

TABLE_NAME = os.environ["PROFILE_TABLE_NAME"]
table = boto3.resource("dynamodb").Table(TABLE_NAME)
ALLOWED_FIELDS = ("name", "username", "major", "graduationYear", "bio")
bucket = os.environ["MEDIA_BUCKET_NAME"]
s3 = boto3.client("s3", config=Config(signature_version="s3v4"))

def public_profile(item, user_id):
    profile = {key: item.get(key, "") for key in ALLOWED_FIELDS}
    profile["user_id"] = user_id
    profile["photoKey"] = item.get("photoKey", "")
    profile["photo"] = item.get("photo", "")
    if profile["photoKey"]:
        profile["photo"] = s3.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": profile["photoKey"]}, ExpiresIn=900)
    return profile

def cleanup(key, user_id):
    if key and key.startswith(f"profile-photos/{user_id}/"):
        try:
            s3.delete_object(Bucket=bucket, Key=key)
        except ClientError:
            print("Photo cleanup failed")



def response(status, payload):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps(payload)
    }


def get_claims(event):
    return (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )


def lambda_handler(event, context, member):
    claims = get_claims(event)
    user_id = claims.get("sub")
    if not user_id:
        return response(401, {"message": "Unauthorized"})

    method = (
        event.get("requestContext", {}).get("http", {}).get("method")
        or event.get("httpMethod", "")
    ).upper()

    route = event.get("routeKey", "")
    if method == "POST" and route == "POST /profile/photo-upload-url":
        key = f"profile-photos/{user_id}/pending/{uuid.uuid4()}.jpg"
        upload = s3.generate_presigned_post(Bucket=bucket, Key=key,
            Fields={"Content-Type": "image/jpeg"},
            Conditions=[{"Content-Type": "image/jpeg"}, ["content-length-range", 1, 153600]], ExpiresIn=300)
        return response(200, {"photoKey": key, "uploadUrl": upload["url"], "fields": upload["fields"]})

    if method == "DELETE" and route == "DELETE /profile/photo":
        try:
            result = table.update_item(Key={"user_id": user_id},
                UpdateExpression="REMOVE photoKey, photo", ConditionExpression="attribute_exists(user_id)", ReturnValues="ALL_OLD")
            cleanup(result.get("Attributes", {}).get("photoKey"), user_id)
            return response(200, {"photo": "", "photoKey": ""})
        except ClientError:
            return response(500, {"message": "Could not remove photo"})

    if method == "GET":
        try:
            result = table.get_item(Key={"user_id": user_id}, ConsistentRead=True)
            item = result.get("Item")
            if not item:
                # Recovery if confirmation succeeded but the trigger failed.
                # The outer wrapper already validated live membership and suspension.
                item = initialize_profile(table, user_id, member["email"])
                if not item:
                    return response(503, {"message": "Profile initialization is temporarily unavailable"})
            # Return only profile fields; never expose internal account metadata.
            return response(200, public_profile(item, user_id))
        except ClientError:
            return response(500, {"message": "Could not retrieve your profile"})

    if method == "PUT":
        raw_body = event.get("body") or "{}"
        if event.get("isBase64Encoded"):
            raw_body = base64.b64decode(raw_body).decode("utf-8")
        try:
            body = json.loads(raw_body)
        except (TypeError, json.JSONDecodeError):
            return response(400, {"message": "Invalid JSON body"})
        if not isinstance(body, dict):
            return response(400, {"message": "Profile data must be an object"})

        updates = {}
        for field in ALLOWED_FIELDS:
            if field in body:
                value = body[field]
                if not isinstance(value, str):
                    return response(400, {"message": f"{field} must be text"})
                value = value.strip()
                limit = 200 * 1024 if field == "photo" else (240 if field == "bio" else 80)
                if len(value.encode("utf-8")) > limit:
                    return response(400, {"message": f"{field} is too large"})
                updates[field] = value

        pending = body.get("photoKey")
        if "photoKey" in body and (not isinstance(pending, str) or not re.fullmatch(re.escape(f"profile-photos/{user_id}/pending/") + r"[0-9a-f-]{36}\.jpg", pending)):
            return response(400, {"message": "Invalid photo key"})
        if not updates and not pending:
            return response(400, {"message": "No supported profile fields were provided"})
        if "name" in updates and not updates["name"]:
            return response(400, {"message": "Name cannot be empty"})
        if "username" in updates and updates["username"] and not re.fullmatch(r"[A-Za-z0-9_.-]{2,30}", updates["username"]):
            return response(400, {"message": "Username must be 2–30 letters, numbers, dots, underscores, or hyphens"})
        if "graduationYear" in updates and updates["graduationYear"] and not re.fullmatch(r"20[2-9][0-9]", updates["graduationYear"]):
            return response(400, {"message": "Enter a valid graduation year"})

        final_key = None

        if pending:
            try:
                obj = s3.get_object(
                    Bucket=bucket,
                    Key=pending
                )

                with obj["Body"] as stream:
                    data = stream.read(153601)

                if len(data) > 153600:
                    raise ValueError("Too large")

                with Image.open(io.BytesIO(data)) as image:
                    if image.format != "JPEG" or max(image.size) > 512:
                        raise ValueError("Invalid image")

                    image.load()
                    clean = io.BytesIO()

                    image.convert("RGB").save(
                        clean,
                        format="JPEG",
                        quality=85
                    )

                if clean.tell() > 153600:
                    raise ValueError("Too large")

                final_key = (
                    f"profile-photos/{user_id}/{uuid.uuid4()}.jpg"
                )

                s3.put_object(
                    Bucket=bucket,
                    Key=final_key,
                    Body=clean.getvalue(),
                    ContentType="image/jpeg"
                )

                updates["photoKey"] = final_key
                updates["photo"] = ""

            except Exception as error:
                print("Photo processing failed:", type(error).__name__)

                return response(
                    400,
                    {"message": "Invalid or missing uploaded photo"}
                )

        old_profile = table.get_item(Key={"user_id": user_id}, ConsistentRead=True).get("Item", {})
        if not old_profile:
            return response(404, {"message": "Profile not found"})
        if "name" in updates or "username" in updates:
            updates["search_partition"] = "PEOPLE"
            if "name" in updates:
                updates["name_search"] = (updates["name"] or " ").lower()
            if "username" in updates:
                updates["username_search"] = (updates["username"] or " ").lower()
        expression_names = {
            f"#{key}": key for key in updates
        }

        expression_values = {
            f":{key}": value for key, value in updates.items()
        }

        expression_names["#updated_at"] = "updated_at"

        expression_values[":updated_at"] = (
            datetime.now(timezone.utc).isoformat()
        )

        update_expression = "SET " + ", ".join(
            f"#{key} = :{key}" for key in updates
        ) + ", #updated_at = :updated_at"

        try:
            old = old_profile
            if "username" in updates:
                serializer = TypeSerializer()
                def av(data): return {k: serializer.serialize(v) for k,v in data.items()}
                previous = old.get("username", "").lower()
                chosen = updates["username"].lower()
                names = {**expression_names, "#old": "username"}
                values = dict(expression_values)
                condition = "attribute_exists(user_id) AND attribute_not_exists(#old)"
                if "username" in old:
                    condition = "attribute_exists(user_id) AND #old = :old"
                    values[":old"] = old["username"]
                tx = [{"Update": {"TableName": TABLE_NAME, "Key": av({"user_id": user_id}), "UpdateExpression": update_expression, "ExpressionAttributeNames": names, "ExpressionAttributeValues": av(values), "ConditionExpression": condition}}]
                if chosen:
                    tx.append({"Put": {"TableName": TABLE_NAME, "Item": av({"user_id": "USERNAME#"+chosen, "owner": user_id}), "ConditionExpression": "attribute_not_exists(user_id) OR #owner = :owner", "ExpressionAttributeNames": {"#owner":"owner"}, "ExpressionAttributeValues": av({":owner":user_id})}})
                if previous and previous != chosen:
                    tx.append({"Delete": {"TableName": TABLE_NAME, "Key": av({"user_id":"USERNAME#"+previous}), "ConditionExpression":"attribute_not_exists(user_id) OR #owner = :owner", "ExpressionAttributeNames":{"#owner":"owner"}, "ExpressionAttributeValues":av({":owner":user_id})}})
                boto3.client("dynamodb").transact_write_items(TransactItems=tx)
            else:
                result = table.update_item(Key={"user_id":user_id}, UpdateExpression=update_expression, ExpressionAttributeNames=expression_names, ExpressionAttributeValues=expression_values, ConditionExpression="attribute_exists(user_id)", ReturnValues="ALL_OLD")
                old = result.get("Attributes", {})
            item = {**old, **updates}

            if final_key:
                cleanup(old.get("photoKey"), user_id)
                cleanup(pending, user_id)

            return response(
                200,
                public_profile(item, user_id)
            )

        except ClientError as error:
            details = error.response.get("Error", {})
            if details.get("Code") == "TransactionCanceledException":
                return response(409, {"message": "Username unavailable or profile changed. Reload and try again."})

            print(json.dumps({
                "operation": "save_profile",
                "errorCode": details.get("Code"),
                "errorMessage": details.get("Message")
            }))

            return response(
                500,
                {"message": "Could not save your profile"}
            )

    return response(405, {"message": "Method not allowed"})


def moderation_suspended(user):
    row = _moderation_table.get_item(Key={'pk':'USER#'+user,'sk':'STATE'}, ConsistentRead=True).get('Item', {})
    return bool(row.get('suspended') and (not row.get('until') or row['until'] > int(_moderation_time.time())))
_original_marketplace_handler = lambda_handler
def lambda_handler(event, context):
    claims = event.get('requestContext', {}).get('authorizer', {}).get('jwt', {}).get('claims', {})
    user = claims.get('sub')
    if not user or claims.get('token_use') != 'access':
        return {'statusCode':401,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':_moderation_json.dumps({'message':'Unauthorized'})}
    try:
        member = require_member(event)
        if user and moderation_suspended(user):
            return {'statusCode':403,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':_moderation_json.dumps({'message':'Your marketplace access is suspended.'})}
        return _original_marketplace_handler(event, context, member)
    except MembershipError as error:
        return failure(error)
    except Exception:
        import logging
        logging.exception('Marketplace request failed')
        return {'statusCode':500,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':_moderation_json.dumps({'message':'Service temporarily unavailable'})}
