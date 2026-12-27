from ttu_membership import require_member, MembershipError, failure, verified_ttu_attributes
import base64
import json
import os
import uuid
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError

DB = boto3.resource('dynamodb')
SAVED = DB.Table(os.environ['SAVED_TABLE_NAME'])
LISTINGS = DB.Table(os.environ['LISTINGS_TABLE_NAME'])
BUCKET = os.environ['MEDIA_BUCKET_NAME']
S3 = boto3.client('s3', config=Config(signature_version='s3v4'))


def response(status, data):
    return {'statusCode': status, 'headers': {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}, 'body': json.dumps(data, default=str)}


def valid_id(value):
    try:
        return isinstance(value, str) and str(uuid.UUID(value)) == value
    except (ValueError, TypeError, AttributeError):
        return False


def browse(user, params):
    try:
        limit = int(params.get('limit', '20'))
        if not 1 <= limit <= 50:
            raise ValueError()
        mode = params.get('mode', 'items')
        if mode not in ('items', 'ids'):
            raise ValueError()
        args = {'KeyConditionExpression': Key('user_id').eq(user), 'Limit': limit, 'ConsistentRead': True}
        if params.get('cursor'):
            cursor = json.loads(base64.urlsafe_b64decode(params['cursor']))
            if set(cursor) != {'user_id', 'listing_id'} or cursor['user_id'] != user or not valid_id(cursor['listing_id']):
                raise ValueError()
            args['ExclusiveStartKey'] = cursor
    except (ValueError, TypeError, KeyError, UnicodeError):
        return response(400, {'message': 'Invalid pagination parameters'})
    result = SAVED.query(**args)
    rows = []
    for saved in result.get('Items', []):
        lid = saved['listing_id']
        row = {'id': lid, 'listing_id': lid, 'savedAt': saved['saved_at']}
        if mode == 'items':
            item = LISTINGS.get_item(Key={'listing_id': lid}, ConsistentRead=True).get('Item')
            if not item or item.get('status')=='removed' or moderation_suspended(item['seller_id']):
                row.update(title='Listing no longer available', status='unavailable')
            else:
                row.update({k: item.get(k) for k in ('title', 'price', 'status', 'category', 'condition')})
                row.update(createdAt=item.get('created_at'), sellerName=item.get('seller_name', 'TTU student'))
                prefix = f"listing-photos/{item['seller_id']}/{lid}/"
                keys = [k for k in item.get('photo_keys', []) if isinstance(k, str) and k.startswith(prefix)]
                row['image'] = S3.generate_presigned_url('get_object', Params={'Bucket': BUCKET, 'Key': keys[0]}, ExpiresIn=900) if keys else ''
        rows.append(row)
    last = result.get('LastEvaluatedKey')
    return response(200, {'items': rows, 'cursor': base64.urlsafe_b64encode(json.dumps(last).encode()).decode() if last else None})


def lambda_handler(event, context):
    try:
        claims = event.get('requestContext', {}).get('authorizer', {}).get('jwt', {}).get('claims', {})
        user = claims.get('sub')
        if not valid_id(user) or claims.get('token_use') != 'access':
            return response(401, {'message': 'Unauthorized'})
        route = event.get('routeKey')
        if route == 'GET /saved-items':
            return browse(user, event.get('queryStringParameters') or {})
        if route not in ('PUT /saved-items/{listing_id}', 'DELETE /saved-items/{listing_id}'):
            return response(404, {'message': 'Route not found'})
        lid = (event.get('pathParameters') or {}).get('listing_id')
        if not valid_id(lid):
            return response(400, {'message': 'Invalid listing ID'})
        key = {'user_id': user, 'listing_id': lid}
        if route.startswith('DELETE'):
            SAVED.delete_item(Key=key)
            return response(200, {'saved': False})
        item = LISTINGS.get_item(Key={'listing_id': lid}, ConsistentRead=True).get('Item')
        if not item or item.get('status') != 'active' or moderation_suspended(item['seller_id']):
            return response(409, {'message': 'This listing is no longer available to save'})
        try:
            SAVED.put_item(Item={**key, 'saved_at': datetime.now(timezone.utc).isoformat()}, ConditionExpression='attribute_not_exists(listing_id)')
        except ClientError as error:
            if error.response['Error']['Code'] != 'ConditionalCheckFailedException':
                raise
        return response(200, {'saved': True})
    except Exception as error:
        print('Saved items error:', type(error).__name__)
        return response(500, {'message': 'Saved items request failed'})


# Append to the end of the existing lambda_function.py (once).
import os as _moderation_os
import time as _moderation_time
import json as _moderation_json
import boto3 as _moderation_boto3
_moderation_table = _moderation_boto3.resource('dynamodb').Table(_moderation_os.environ['ADMIN_TABLE_NAME'])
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
        return _original_marketplace_handler(event, context)
    except MembershipError as error:
        return failure(error)
    except Exception:
        import logging
        logging.exception('Marketplace request failed')
        return {'statusCode':500,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':_moderation_json.dumps({'message':'Service temporarily unavailable'})}
