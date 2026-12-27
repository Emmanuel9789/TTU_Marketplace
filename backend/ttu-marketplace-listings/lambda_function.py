from ttu_membership import require_member, MembershipError, failure, verified_ttu_attributes
import base64
import io
import json
import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError
from PIL import Image

DB = boto3.resource('dynamodb')
TABLE = DB.Table(os.environ['LISTINGS_TABLE_NAME'])
PROFILES = DB.Table(os.environ['PROFILES_TABLE_NAME'])
CHAT = DB.Table(os.environ['CHAT_TABLE_NAME'])
BUCKET = os.environ['MEDIA_BUCKET_NAME']
S3 = boto3.client('s3', config=Config(signature_version='s3v4'))
MAX_BYTES = 2 * 1024 * 1024
CATEGORIES = {'Textbooks', 'Electronics', 'Furniture', 'Clothing', 'Entertainment', 'School Supplies', 'Sports & Outdoors', 'Appliances', 'Beauty & Personal Care', 'Services', 'Miscellaneous'}
CONDITIONS = {'New', 'Like New', 'Good', 'Fair'}

class Problem(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message

def now():
    return datetime.now(timezone.utc).isoformat()

def response(status, data):
    return {'statusCode': status, 'headers': {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}, 'body': json.dumps(data, default=str)}

def identifier(value):
    try:
        if str(uuid.UUID(value)) == value:
            return value
    except (ValueError, TypeError, AttributeError):
        pass
    raise Problem(400, 'Invalid listing ID')

def body(event):
    try:
        raw = event.get('body') or '{}'
        if event.get('isBase64Encoded'):
            raw = base64.b64decode(raw)
        data = json.loads(raw, parse_float=Decimal)
        if isinstance(data, dict):
            return data
    except (ValueError, TypeError):
        pass
    raise Problem(400, 'Invalid JSON body')

def price(value):
    try:
        if isinstance(value, bool):
            raise ValueError()
        p = Decimal(str(value))
        if p.is_finite() and 0 <= p <= 1000000 and p == p.quantize(Decimal('.01')):
            return p.quantize(Decimal('.01'))
    except (InvalidOperation, ValueError):
        pass
    raise Problem(400, 'Invalid price')

def fields(data):
    result = {}
    for field, limit in [('title',100), ('description',2000), ('location',120), ('category',80), ('condition',30)]:
        value = data.get(field, '')
        if not isinstance(value, str) or len(value.strip()) > limit or (field != 'location' and not value.strip()):
            raise Problem(400, 'Invalid ' + field)
        result[field] = value.strip()
    if result['category'] not in CATEGORIES or result['condition'] not in CONDITIONS:
        raise Problem(400, 'Invalid category or condition')
    result['price'] = price(data.get('price'))
    return result

def signed(key):
    return S3.generate_presigned_url('get_object', Params={'Bucket': BUCKET, 'Key': key}, ExpiresIn=900)

def present(item):
    images = [signed(k) for k in item.get('photo_keys', [])]
    return {**{k: item[k] for k in ('title','category','price','condition','description','location','status')}, 'id': item['listing_id'], 'listing_id': item['listing_id'], 'sellerId': item['seller_id'], 'seller_id': item['seller_id'], 'createdAt': item['created_at'], 'updatedAt': item['updated_at'], 'images': images, 'image': images[0] if images else '', 'sellerName': item.get('seller_name','TTU student')}

def get_listing(lid):
    item = TABLE.get_item(Key={'listing_id': identifier(lid)}, ConsistentRead=True).get('Item')
    if not item:
        raise Problem(404, 'Listing not found')
    return item

def owned(lid, user):
    item = get_listing(lid)
    if item.get('status') == 'removed':
        raise Problem(403, 'This listing has been removed.')
    if item['seller_id'] != user:
        raise Problem(403, 'You do not own this listing')
    return item

def cleanup(keys):
    for key in keys:
        try:
            S3.delete_object(Bucket=BUCKET, Key=key)
        except ClientError:
            print('Listing photo cleanup failed:', key)

def authorize(data, user):
    lid = data.get('listing_id') or data.get('listingId')
    if lid:
        owned(lid, user)
    else:
        lid = str(uuid.uuid4())
    count = data.get('count')
    if type(count) is not int or not 3 <= count <= 5:
        raise Problem(400, 'Select 3 to 5 photos')
    uploads = []
    for _ in range(count):
        key = f'listing-photos/pending/{user}/{lid}/{uuid.uuid4()}.jpg'
        post = S3.generate_presigned_post(Bucket=BUCKET, Key=key, Fields={'Content-Type':'image/jpeg'}, Conditions=[{'Content-Type':'image/jpeg'}, ['content-length-range',1,MAX_BYTES]], ExpiresIn=300)
        uploads.append({'photoKey':key, 'uploadUrl':post['url'], 'fields':post['fields']})
    return {'listing_id':lid, 'listingId':lid, 'uploads':uploads}

def promote(keys, user, lid):
    prefix = f'listing-photos/pending/{user}/{lid}/'
    if not isinstance(keys,list) or not 3 <= len(keys) <= 5 or any(not isinstance(k,str) for k in keys) or len(set(keys)) != len(keys):
        raise Problem(400,'Provide 3 to 5 distinct uploaded photos')
    for key in keys:
        if not key.startswith(prefix) or not key.endswith('.jpg'):
            raise Problem(400,'Invalid photo key')
        identifier(key[len(prefix):-4])
    final = []
    try:
        for key in keys:
            obj = S3.get_object(Bucket=BUCKET, Key=key)
            with obj['Body'] as stream:
                raw = stream.read(MAX_BYTES+1)
            if len(raw) > MAX_BYTES:
                raise ValueError('Image too large')
            with Image.open(io.BytesIO(raw)) as img:
                if img.format != 'JPEG' or max(img.size) > 1200:
                    raise ValueError('Invalid image')
                img.load()
                out = io.BytesIO()
                img.convert('RGB').save(out, format='JPEG', quality=85)
            if out.tell() > MAX_BYTES:
                raise ValueError('Image too large')
            dest = f'listing-photos/{user}/{lid}/{uuid.uuid4()}.jpg'
            S3.put_object(Bucket=BUCKET, Key=dest, Body=out.getvalue(), ContentType='image/jpeg')
            final.append(dest)
    except Exception:
        cleanup(final)
        raise Problem(400,'Invalid or missing uploaded photo')
    return final

def create(data,user):
    lid = identifier(data.get('listing_id') or data.get('listingId'))
    item = fields(data)
    profile = PROFILES.get_item(Key={'user_id':user}).get('Item',{})
    pending = data.get('photoKeys')
    photos = promote(pending,user,lid)
    stamp = now()
    item.update(listing_id=lid,seller_id=user,seller_name=profile.get('name') or 'TTU student',photo_keys=photos,status='active',category_status=item['category']+'#active',created_at=stamp,updated_at=stamp)
    try:
        TABLE.put_item(Item=item,ConditionExpression='attribute_not_exists(listing_id)')
    except ClientError as e:
        if e.response['Error']['Code']=='ConditionalCheckFailedException':
            cleanup(photos)
            raise Problem(409,'Listing already exists')
        raise
    cleanup(pending)
    return present(item)

def change(old, updates):
    updates['updated_at'] = now()
    names = {f'#f{i}':k for i,k in enumerate(updates)}
    values = {f':v{i}':v for i,v in enumerate(updates.values())}
    values.update({':owner':old['seller_id'],':old':old['updated_at']})
    try:
        result = TABLE.update_item(Key={'listing_id':old['listing_id']}, UpdateExpression='SET '+', '.join(f'#f{i} = :v{i}' for i in range(len(updates))), ExpressionAttributeNames=names, ExpressionAttributeValues=values, ConditionExpression='seller_id = :owner AND updated_at = :old', ReturnValues='ALL_NEW')
    except ClientError as e:
        if e.response['Error']['Code']=='ConditionalCheckFailedException':
            raise Problem(409,'Listing changed; reload and retry')
        raise
    return result['Attributes']

def edit(data,user,lid):
    old = owned(lid,user)
    updates = fields({**old,**data})
    updates['category_status'] = updates['category']+'#'+old['status']
    pending = data.get('photoKeys')
    if pending is not None:
        updates['photo_keys'] = promote(pending,user,lid)
    try:
        item = change(old,updates)
    except Problem:
        if pending is not None:
            cleanup(updates['photo_keys'])
        raise
    if pending is not None:
        cleanup(old['photo_keys']); cleanup(pending)
    return present(item)

def browse(params,user,mine=False,seller=None):
    try:
        limit = int(params.get('limit',20))
        if not 1 <= limit <= 50: raise ValueError()
    except ValueError:
        raise Problem(400,'Invalid limit')
    category = params.get('category','')
    if category and category not in CATEGORIES: raise Problem(400,'Invalid category')
    if mine or seller:
        index, pk, val = 'seller-created-index','seller_id',seller or user
    elif category:
        index, pk, val = 'category-status-created-index','category_status',category+'#active'
    else:
        index, pk, val = 'status-created-index','status','active'
    query = params.get('q','').casefold()[:100]
    condition = params.get('condition','')
    if condition and condition not in CONDITIONS: raise Problem(400,'Invalid condition')
    low = price(params['minPrice']) if params.get('minPrice') else Decimal(0)
    high = price(params['maxPrice']) if params.get('maxPrice') else Decimal(1000000)
    if low > high: raise Problem(400,'Invalid price range')
    args = {'IndexName':index,'KeyConditionExpression':Key(pk).eq(val),'ScanIndexForward':params.get('sort')!='oldest','Limit':limit}
    if params.get('cursor'):
        try:
            cursor = json.loads(base64.urlsafe_b64decode(params['cursor']))
            if set(cursor) != {pk,'listing_id','created_at'} or cursor[pk]!=val or any(not isinstance(v,str) for v in cursor.values()): raise ValueError()
            identifier(cursor['listing_id'])
            args['ExclusiveStartKey']=cursor
        except Exception:
            raise Problem(400,'Invalid cursor')
    rows=[]; last=None
    for _ in range(10):
        args['Limit']=limit-len(rows)
        result=TABLE.query(**args)
        for item in result.get('Items',[]):
            if not mine and (item['status']!='active' or moderation_suspended(item['seller_id'])): continue
            if condition and item['condition']!=condition: continue
            if not low <= item['price'] <= high: continue
            if query and query not in (item['title']+' '+item['description']).casefold(): continue
            rows.append(present(item))
        last=result.get('LastEvaluatedKey')
        if not last or len(rows)>=limit: break
        args['ExclusiveStartKey']=last
    return {'listings':rows,'cursor':base64.urlsafe_b64encode(json.dumps(last).encode()).decode() if last else None}

def seller_stats(user):
    counts = {'activeCount': 0, 'soldCount': 0}
    args = {'IndexName': 'seller-created-index',
            'KeyConditionExpression': Key('seller_id').eq(user),
            'ProjectionExpression': '#s', 'ExpressionAttributeNames': {'#s': 'status'}}
    while True:
        result = TABLE.query(**args)
        for item in result.get('Items', []):
            if item.get('status') == 'active': counts['activeCount'] += 1
            elif item.get('status') == 'sold': counts['soldCount'] += 1
        if not result.get('LastEvaluatedKey'): return counts
        args['ExclusiveStartKey'] = result['LastEvaluatedKey']


def seller_profile(user):
    identifier(user)
    item = PROFILES.get_item(Key={'user_id': user}, ConsistentRead=True).get('Item')
    if not item: raise Problem(404, 'Seller profile not found')
    result = {k: item.get(k, '') for k in ('name', 'username', 'major', 'graduationYear', 'bio')}
    prefs = CHAT.get_item(Key={'pk':'U#'+user,'sk':'PRIVACY'}, ConsistentRead=True).get('Item',{})
    if prefs.get('showEducation',False) is not True:
        result['major'] = result['graduationYear'] = ''
    if prefs.get('showBio',True) is not True:
        result['bio'] = ''
    key = item.get('photoKey', '')
    result['photo'] = signed(key) if isinstance(key, str) and key.startswith(f'profile-photos/{user}/') else ''
    result['user_id'] = user
    return {**result, **seller_stats(user)}

def lambda_handler(event,context):
    try:
        claims=event.get('requestContext',{}).get('authorizer',{}).get('jwt',{}).get('claims',{})
        user=claims.get('sub')
        if not user or claims.get('token_use')!='access': raise Problem(401,'Unauthorized')
        identifier(user)
        route=event.get('routeKey','')
        lid=(event.get('pathParameters') or {}).get('listing_id')
        params=event.get('queryStringParameters') or {}
        if route=='POST /listings/upload-urls': return response(200,authorize(body(event),user))
        if route=='POST /listings': return response(201,create(body(event),user))
        if route=='GET /listings': return response(200,browse(params,user))
        if route=='GET /my-listings/stats': return response(200,seller_stats(user))
        if route=='GET /public-profiles/{user_id}': return response(200,seller_profile((event.get('pathParameters') or {}).get('user_id')))
        if route=='GET /public-profiles/{user_id}/listings':
            seller = identifier((event.get('pathParameters') or {}).get('user_id'))
            return response(200,browse(params,user,seller=seller))
        if route=='GET /my-listings': return response(200,browse(params,user,True))
        if route=='GET /listings/{listing_id}':
            item=get_listing(lid)
            if item['status']=='removed' or moderation_suspended(item['seller_id']): raise Problem(404,'Listing unavailable')
            return response(200,present(item))
        if route=='PUT /listings/{listing_id}': return response(200,edit(body(event),user,lid))
        if route=='PATCH /listings/{listing_id}/status':
            old=owned(lid,user); status=body(event).get('status')
            if status not in ('active','sold'): raise Problem(400,'Invalid status')
            return response(200,present(change(old,{'status':status,'category_status':old['category']+'#'+status})))
        if route=='DELETE /listings/{listing_id}':
            old=owned(lid,user)
            TABLE.delete_item(Key={'listing_id':lid},ConditionExpression='seller_id = :owner AND updated_at = :old',ExpressionAttributeValues={':owner':user,':old':old['updated_at']})
            cleanup(old['photo_keys'])
            return response(200,{'message':'Listing deleted'})
        raise Problem(404,'Route not found')
    except Problem as e:
        return response(e.status,{'message':e.message})
    except ClientError as e:
        print('AWS error:',e.response['Error']['Code'])
        if e.response['Error']['Code']=='ConditionalCheckFailedException': return response(409,{'message':'Listing changed; reload and retry'})
        return response(500,{'message':'Marketplace request failed'})
    except Exception as e:
        print('Unexpected error:',type(e).__name__)
        return response(500,{'message':'Marketplace request failed'})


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
