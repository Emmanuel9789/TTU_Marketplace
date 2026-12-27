from ttu_membership import require_member, MembershipError, failure, verified_ttu_attributes
import os, json, uuid, hashlib, time, logging
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError
D=boto3.resource('dynamodb')
T=D.Table(os.environ['SUPPORT_TABLE_NAME'])
L=D.Table(os.environ['LISTINGS_TABLE_NAME'])
P=D.Table(os.environ['PROFILES_TABLE_NAME'])
C=D.Table(os.environ['CHAT_TABLE_NAME'])
S=TypeSerializer()
def av(x): return {k:S.serialize(v) for k,v in x.items()}
def out(code,data): return {'statusCode':code,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':json.dumps(data,default=str)}
def uid(x): return str(uuid.UUID(x))
def get(table,key): return table.get_item(Key=key,ConsistentRead=True).get('Item')
def handler(event,context):
 try:
  claims=event.get('requestContext',{}).get('authorizer',{}).get('jwt',{}).get('claims',{})
  if claims.get('token_use')!='access' or not claims.get('sub'): return out(401,{'message':'Unauthorized'})
  user=uid(claims['sub']); pk='U#'+user; route=event.get('routeKey'); q=event.get('queryStringParameters') or {}
  if route=='GET /support/tickets':
   args={'KeyConditionExpression':Key('pk').eq(pk)&Key('sk').begins_with('T#'),'ScanIndexForward':False,'Limit':20,'ConsistentRead':True}
   cursor=q.get('cursor')
   if cursor:
    if not cursor.startswith('T#') or len(cursor)>100: return out(400,{'message':'Invalid cursor'})
    args['ExclusiveStartKey']={'pk':pk,'sk':cursor}
   r=T.query(**args)
   return out(200,{'tickets':[{k:v for k,v in x.items() if k in ('ticketId','kind','reason','details','target','createdAt','status','adminResponse')} for x in r['Items']],'cursor':r.get('LastEvaluatedKey',{}).get('sk','')})
  if route!='POST /support/tickets': return out(404,{'message':'Route not found'})
  b=json.loads(event.get('body') or '{}'); kind=b.get('kind'); reason=b.get('reason',''); details=b.get('details',''); target=b.get('target','')
  if kind not in ('listing','user','conversation','technical','support') or not all(isinstance(x,str) for x in (reason,details,target)): return out(400,{'message':'Invalid report'})
  reason=reason.strip(); details=details.strip(); target=target.strip()
  if not 1<=len(reason)<=120 or not 10<=len(details)<=2000 or len(target)>120: return out(400,{'message':'Enter a reason and 10–2000 characters of details'})
  subject=''; evidence=[]
  if kind=='listing':
   target=uid(target); row=get(L,{'listing_id':target})
   if not row: return out(404,{'message':'Listing not found'})
   subject=row['seller_id']; evidence=[{k:row[k] for k in ('listing_id','title','description','status','seller_id') if k in row}]
  elif kind=='user':
   target=uid(target)
   if not get(P,{'user_id':target}): return out(404,{'message':'Student not found'})
   subject=target
  elif kind=='conversation':
   if len(target)!=64 or any(c not in '0123456789abcdef' for c in target): return out(400,{'message':'Invalid conversation'})
   m=get(C,{'pk':pk,'sk':'C#'+target})
   if not m: return out(404,{'message':'Conversation not found'})
   subject=m['peer'] # No automatic private message collection.
  else: target=''
  if subject==user: return out(400,{'message':'You cannot report yourself'})
  stamp=datetime.now(timezone.utc).isoformat(); tid=str(uuid.uuid4()); now=int(time.time()); fingerprint=hashlib.sha256(json.dumps([kind,target,reason,details]).encode()).hexdigest()
  item={'pk':pk,'sk':'T#'+stamp+'#'+tid,'ticketId':tid,'kind':kind,'reason':reason,'details':details,'target':target,'subjectId':subject,'reporterId':user,'createdAt':stamp,'status':'submitted','evidence':evidence,'queuePk':'QUEUE','queueSk':stamp+'#'+tid}
  guard={'pk':pk,'sk':'D#'+fingerprint,'expires_at':now+86400}
  try:
   boto3.client('dynamodb').transact_write_items(TransactItems=[{'Put':{'TableName':T.name,'Item':av(item),'ConditionExpression':'attribute_not_exists(pk)'}},{'Put':{'TableName':T.name,'Item':av(guard),'ConditionExpression':'attribute_not_exists(pk) OR expires_at < :now','ExpressionAttributeValues':av({':now':now})}},{'Update':{'TableName':T.name,'Key':av({'pk':pk,'sk':'RATE#'+str(now//3600)}),'UpdateExpression':'SET expires_at=:expiry ADD #n :one','ConditionExpression':'attribute_not_exists(#n) OR #n < :max','ExpressionAttributeNames':{'#n':'count'},'ExpressionAttributeValues':av({':expiry':now+7200,':one':1,':max':5})}}])
  except ClientError as e:
   if e.response['Error']['Code']=='TransactionCanceledException': return out(409,{'message':'Duplicate report, hourly limit reached, or concurrent request. Check your history before retrying.'})
   raise
  return out(201,{'ticketId':tid,'status':'submitted'})
 except (ValueError,TypeError,AttributeError): return out(400,{'message':'Invalid request'})
 except Exception:
  logging.exception('Support request failed'); return out(500,{'message':'Unable to process support request'})
lambda_handler=handler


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
