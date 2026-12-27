from ttu_membership import require_member, MembershipError, failure, verified_ttu_attributes
import os,json,time,uuid,hashlib,logging
from datetime import datetime,timezone
import boto3
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError
D=boto3.resource('dynamodb'); C=D.Table(os.environ['CHAT_TABLE_NAME']); L=D.Table(os.environ['LISTINGS_TABLE_NAME']); P=D.Table(os.environ['PROFILES_TABLE_NAME']); S=boto3.client('s3'); B=os.environ['MEDIA_BUCKET_NAME']; ser=TypeSerializer()
def av(d): return {k:ser.serialize(v) for k,v in d.items()}
def now(): return datetime.now(timezone.utc).isoformat()
def out(code,data): return {'statusCode':code,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':json.dumps(data,default=str)}
class Bad(Exception):
 def __init__(self,code,msg): self.code=code; self.msg=msg

def get(pk,sk): return C.get_item(Key={'pk':pk,'sk':sk},ConsistentRead=True).get('Item')
def query(pk,prefix,limit=50, before=None, after=None, reverse=False):
 cond=Key('pk').eq(pk)&(Key('sk').between(prefix, before) if before else Key('sk').gt(after) if after else Key('sk').begins_with(prefix))
 return C.query(KeyConditionExpression=cond,Limit=limit,ScanIndexForward=not reverse,ConsistentRead=True).get('Items',[])
def photo(key,prefix):
 return S.generate_presigned_url('get_object',Params={'Bucket':B,'Key':key},ExpiresIn=900) if isinstance(key,str) and key.startswith(prefix) else ''
def person(uid):
 p=P.get_item(Key={'user_id':uid}).get('Item',{}); return {'name':p.get('name') or p.get('username') or 'TTU student','avatarUrl':photo(p.get('photoKey'),'profile-photos/'+uid+'/')}
def membership(uid,cid):
 m=get('U#'+uid,'C#'+cid)
 if not m: raise Bad(404,'Conversation not found')
 return m

def summary(m):
 c=get('C#'+m['cid'],'META'); p=person(m['peer']); return {**p,'id':m['cid'],'peerId':m['peer'],'listing':c['listing'],'lastMessage':m.get('lastMessage',''),'updatedAt':m['updatedAt'],'unreadCount':int(m.get('unread',0))}
def transaction(items): boto3.client('dynamodb').transact_write_items(TransactItems=items)
def put(item,condition=None):
 x={'TableName':C.name,'Item':av(item)}
 if condition:x['ConditionExpression']=condition
 return {'Put':x}
def update(pk,sk,expr,vals): return {'Update':{'TableName':C.name,'Key':av({'pk':pk,'sk':sk}),'UpdateExpression':expr,'ExpressionAttributeValues':av(vals),'ConditionExpression':'attribute_exists(pk)'}}
def user_rows(u,prefix):
 args={'KeyConditionExpression':Key('pk').eq('U#'+u)&Key('sk').begins_with(prefix),'ConsistentRead':True}
 while True:
  r=C.query(**args)
  yield from r['Items']
  if not r.get('LastEvaluatedKey'): break
  args['ExclusiveStartKey']=r['LastEvaluatedKey']

def notification_enabled(u):
 return (get('U#'+u,'NOTIFICATION_PREFS') or {}).get('messages',True) is True

def notification_read(u,cid,stamp):
 if not isinstance(stamp,str) or len(stamp)>64: raise Bad(400,'Invalid notification timestamp')
 try:
  C.update_item(Key={'pk':'U#'+u,'sk':'N#'+cid},UpdateExpression='SET #r=:yes',ConditionExpression='createdAt=:stamp',ExpressionAttributeNames={'#r':'read'},ExpressionAttributeValues={':yes':True,':stamp':stamp})
 except ClientError as e:
  if e.response['Error']['Code']!='ConditionalCheckFailedException': raise

def notification_routes(route,u,q,body,cid):
 if route=='GET /notifications/preferences': return out(200,{'messages':notification_enabled(u)})
 if route=='PUT /notifications/preferences':
  if not isinstance(body.get('messages'),bool): raise Bad(400,'Expected messages boolean')
  C.put_item(Item={'pk':'U#'+u,'sk':'NOTIFICATION_PREFS','messages':body['messages']})
  return out(200,{'messages':body['messages']})
 if route=='GET /notifications/counts':
  messages=sum(int(m.get('unread',0)) for m in user_rows(u,'C#'))
  count=sum(not n.get('read',False) for n in user_rows(u,'N#')) if notification_enabled(u) else 0
  return out(200,{'messages':messages,'notifications':count})
 if route=='GET /notifications':
  if not notification_enabled(u): return out(200,{'notifications':[],'cursor':''})
  rows=sorted(user_rows(u,'N#'),key=lambda n:(n['createdAt'],n['sk']),reverse=True)
  cursor=q.get('cursor','')
  if cursor: rows=[n for n in rows if n['createdAt']+'|'+n['sk']<cursor]
  result=[]
  for n in rows[:20]:
   result.append({**person(n['peer']),'id':n['sk'][2:],'createdAt':n['createdAt'],'read':n.get('read',False),'message':n['message']})
  return out(200,{'notifications':result,'cursor':rows[19]['createdAt']+'|'+rows[19]['sk'] if len(rows)>20 else ''})
 if route=='PUT /notifications/{id}/read':
  if len(cid)!=64 or any(c not in '0123456789abcdef' for c in cid): raise Bad(400,'Invalid notification ID')
  notification_read(u,cid,body.get('createdAt')); return out(200,{})
 if route=='PUT /notifications/read-all':
  for n in user_rows(u,'N#'):
   if not n.get('read',False): notification_read(u,n['sk'][2:],n['createdAt'])
  return out(200,{})
 raise Bad(404,'Route not found')

DEFAULT_PRIVACY={'showEducation':False,'showBio':True,'showOnline':True,'showTyping':True}
def privacy(u):
 row=get('U#'+u,'PRIVACY') or {}
 return {k:row.get(k,v) is True for k,v in DEFAULT_PRIVACY.items()}

def blocked(a,b):
 return bool(get('U#'+a,'BLOCK#'+b) or get('U#'+b,'BLOCK#'+a))
def discovery(u):
 return get('U#'+u,'DISCOVERY') or {'find':'both','messages':'everyone'}
def valid_peer(value):
 return str(uuid.UUID(value))
def throttle(u,kind,limit,seconds):
 stamp=int(time.time()); key={'pk':'U#'+u,'sk':'RATE#'+kind+'#'+str(stamp//seconds)}
 try:
  C.update_item(Key=key,UpdateExpression='SET expires_at=:e ADD hits :one',ConditionExpression='attribute_not_exists(hits) OR hits < :limit',ExpressionAttributeValues={':e':stamp+seconds*2,':one':1,':limit':limit})
 except ClientError as e:
  if e.response['Error']['Code']=='ConditionalCheckFailedException': raise Bad(429,'Too many requests. Try again later.')
  raise

def people_routes(route,u,q,body,cid):
 if route=='GET /people':
  term=q.get('q','').strip().lower().lstrip('@'); mode=q.get('mode','name')
  if not 2<=len(term)<=60 or mode not in ('name','username'): raise Bad(400,'Enter at least two characters')
  throttle(u,'search',60,60)
  index='people-'+mode+'-index'; field=mode+'_search'; args={'IndexName':index,'KeyConditionExpression':Key('search_partition').eq('PEOPLE')&Key(field).begins_with(term),'Limit':20}
  if q.get('cursor'):
   import base64
   k=json.loads(base64.urlsafe_b64decode(q['cursor']).decode())
   if not isinstance(k,dict) or set(k)!={'user_id','search_partition',field} or k['search_partition']!='PEOPLE' or not isinstance(k[field],str) or not k[field].startswith(term): raise Bad(400,'Invalid cursor')
   valid_peer(k['user_id']); args['ExclusiveStartKey']=k
  r=P.query(**args); result=[]
  for p in r['Items']:
   peer=p['user_id']; pref=discovery(peer)['find']
   if peer==u or pref=='none' or (mode=='name' and pref!='both') or blocked(u,peer) or moderation_suspended(peer): continue
   result.append({'id':peer,'name':p.get('name',''),'username':p.get('username',''),**{'avatarUrl':photo(p.get('photoKey'),'profile-photos/'+peer+'/')}})
  import base64
  cursor=base64.urlsafe_b64encode(json.dumps(r['LastEvaluatedKey']).encode()).decode() if r.get('LastEvaluatedKey') else ''
  return out(200,{'people':result,'cursor':cursor})
 if route=='GET /settings/discovery': return out(200,{k:discovery(u)[k] for k in ('find','messages')})
 if route=='PUT /settings/discovery':
  if body.get('find') not in ('both','username','none') or body.get('messages') not in ('everyone','listing','none'): raise Bad(400,'Invalid preferences')
  C.put_item(Item={'pk':'U#'+u,'sk':'DISCOVERY','find':body['find'],'messages':body['messages']}); return out(200,{})
 if route=='GET /blocks': return out(200,{'people':[{'id':r['sk'][6:],**person(r['sk'][6:])} for r in user_rows(u,'BLOCK#')]})
 peer=valid_peer(cid)
 if peer==u: raise Bad(400,'Cannot block yourself')
 if route=='PUT /blocks/{id}':
  if not P.get_item(Key={'user_id':peer}).get('Item'): raise Bad(404,'User not found')
  C.put_item(Item={'pk':'U#'+u,'sk':'BLOCK#'+peer}); return out(200,{})
 if route=='DELETE /blocks/{id}':
  C.delete_item(Key={'pk':'U#'+u,'sk':'BLOCK#'+peer}); return out(200,{})
 raise Bad(404,'Route not found')

def lambda_handler(event,context):
 try:
  claims=event.get('requestContext',{}).get('authorizer',{}).get('jwt',{}).get('claims',{}); u=claims.get('sub')
  if not u or claims.get('token_use')!='access': return out(401,{'message':'Unauthorized'})
  require_member(event)
  if moderation_suspended(u): return out(403,{'message':'Your marketplace access is suspended. Contact support for assistance.'})
  route=event.get('routeKey'); q=event.get('queryStringParameters') or {}; cid=(event.get('pathParameters') or {}).get('id',''); body=json.loads(event.get('body') or '{}')
  if not isinstance(body,dict): raise Bad(400,'Invalid body')
  if route=='GET /settings/privacy': return out(200,privacy(u))
  if route=='PUT /settings/privacy':
   if set(body)!=set(DEFAULT_PRIVACY) or any(type(v) is not bool for v in body.values()): raise Bad(400,'Invalid privacy settings')
   C.put_item(Item={'pk':'U#'+u,'sk':'PRIVACY',**body}); return out(200,body)
  if isinstance(route,str) and ' /notifications'  in route: return notification_routes(route,u,q,body,cid)
  if route in ('GET /people','GET /settings/discovery','PUT /settings/discovery','GET /blocks','PUT /blocks/{id}','DELETE /blocks/{id}'): return people_routes(route,u,q,body,cid)
  if route=='POST /conversations':
   if body.get('listing_id'):
    lid=valid_peer(body['listing_id']); l=L.get_item(Key={'listing_id':lid}).get('Item')
    if not l or l.get('status')!='active': raise Bad(404,'Listing unavailable')
    peer=l['seller_id']; listing={'id':lid,'title':l['title'],'price':str(l['price'])}; cid=hashlib.sha256((lid+'|'+u+'|'+peer).encode()).hexdigest()
   else:
    peer=valid_peer(body.get('peer_id','')); listing=None; cid=hashlib.sha256(('DIRECT|'+'|'.join(sorted([u,peer]))).encode()).hexdigest()
   if peer==u: raise Bad(400,'You cannot message yourself')
   if not P.get_item(Key={'user_id':peer}).get('Item') or moderation_suspended(peer) or blocked(u,peer): raise Bad(403,'Conversation unavailable')
   stamp=now()
   if not get('U#'+u,'C#'+cid):
    pref=discovery(peer)['messages']
    if pref=='none' or (pref=='listing' and not listing): raise Bad(403,'This student is not accepting new conversations of this type')
    throttle(u,'start',10,3600)
   if not get('U#'+u,'C#'+cid):
    try: transaction([put({'pk':'C#'+cid,'sk':'META','listing':listing},'attribute_not_exists(pk)'),*[put({'pk':'U#'+a,'sk':'C#'+cid,'cid':cid,'peer':b,'updatedAt':stamp,'unread':0},'attribute_not_exists(pk)') for a,b in [(u,peer),(peer,u)]]])
    except ClientError:
     if not get('U#'+u,'C#'+cid): raise
   return out(200,{'id':cid})
  if route=='GET /conversations':
   cursor=q.get('cursor'); args={'KeyConditionExpression':Key('pk').eq('U#'+u)&Key('sk').begins_with('C#'),'Limit':30,'ConsistentRead':True}
   if cursor:
    if len(cursor)!=64 or any(x not in '0123456789abcdef' for x in cursor): raise Bad(400,'Invalid cursor')
    args['ExclusiveStartKey']={'pk':'U#'+u,'sk':'C#'+cursor}
   r=C.query(**args); return out(200,{'conversations':[summary(m) for m in r['Items']],'cursor':r.get('LastEvaluatedKey',{}).get('sk','')[2:]})
  if route=='PUT /messaging/presence':
   if not privacy(u)['showOnline']: return out(200,{})
   C.put_item(Item={'pk':'U#'+u,'sk':'PRESENCE','until':int(time.time())+120,'expires_at':int(time.time())+86400}); return out(200,{})
  m=membership(u,cid); peer=m['peer']; pk='C#'+cid
  if route=='PUT /conversations/{id}/typing':
   if blocked(u,peer) or not privacy(u)['showTyping']: return out(200,{})
   C.put_item(Item={'pk':pk,'sk':'T#'+u,'until':int(time.time())+(6 if body.get('typing') is True else 0),'expires_at':int(time.time())+86400}); return out(200,{})
  if route=='POST /conversations/{id}/messages':
   if moderation_suspended(peer) or blocked(u,peer): raise Bad(403,'This conversation is unavailable')
   throttle(u,'send',30,60)
   txt=body.get('text'); mid=str(uuid.UUID(body.get('message_id','')))
   if not isinstance(txt,str) or not txt.strip() or len(txt)>2000: raise Bad(400,'Message must contain 1–2000 characters')
   # Stable request marker prevents duplicate sends on retries.
   stamp=now(); sk='M#'+stamp+'#'+mid; msg={'pk':pk,'sk':sk,'senderId':u,'text':txt.strip(),'createdAt':stamp}
   try: transaction([put({'pk':pk,'sk':'R#'+u+'#'+mid},'attribute_not_exists(pk)'),put(msg),put({'pk':'U#'+peer,'sk':'N#'+cid,'peer':u,'createdAt':stamp,'message':txt.strip()[:180],'read':False}),update('U#'+u,'C#'+cid,'SET lastMessage=:t, updatedAt=:d',{':t':txt.strip(),':d':stamp}),update('U#'+peer,'C#'+cid,'SET lastMessage=:t, updatedAt=:d ADD unread :one',{':t':txt.strip(),':d':stamp,':one':1})])
   except ClientError:
    if not get(pk,'R#'+u+'#'+mid): raise
   return out(200,{})
  if route=='GET /conversations/{id}/messages':
   before=q.get('before'); after=q.get('after')
   if any(v and (not v.startswith('M#') or len(v)>100) for v in (before,after)) or (before and after): raise Bad(400,'Invalid cursor')
   # Range bounded to messages, never metadata or typing records.
   low=after+'\x00' if after else 'M#'; high=before if before else 'M#\uffff'
   rows=C.query(KeyConditionExpression=Key('pk').eq(pk)&Key('sk').between(low,high),Limit=51,ScanIndexForward=bool(after),ConsistentRead=True)['Items']; rows=[r for r in rows if r['sk']!=before][:50]; rows.sort(key=lambda x:x['sk'])
   return out(200,{'messages':[{'id':r['sk'],'senderId':r['senderId'],'text':r['text'],'createdAt':r['createdAt']} for r in rows],'currentUserId':u,'online':not moderation_suspended(peer) and not blocked(u,peer) and privacy(peer)['showOnline'] and int((get('U#'+peer,'PRESENCE') or {}).get('until',0))>time.time(),'typing':not moderation_suspended(peer) and not blocked(u,peer) and privacy(peer)['showTyping'] and int((get(pk,'T#'+peer) or {}).get('until',0))>time.time()})
  if route=='PUT /conversations/{id}/read':
   # Clear only if the latest observed preview still matches; concurrent sends retain unread count.
   try: C.update_item(Key={'pk':'U#'+u,'sk':'C#'+cid},UpdateExpression='SET unread=:z',ConditionExpression='updatedAt=:d',ExpressionAttributeValues={':z':0,':d':body.get('updatedAt','')})
   except ClientError as e:
    if e.response['Error']['Code']!='ConditionalCheckFailedException': raise
   return out(200,{})
  raise Bad(404,'Route not found')
 except MembershipError as e: return failure(e)
 except Bad as e: return out(e.code,{'message':e.msg})
 except (ValueError,TypeError,AttributeError): return out(400,{'message':'Invalid request'})
 except Exception: logging.exception('Messaging request failed'); return out(500,{'message':'Messaging temporarily unavailable'})


# Account moderation check.
import os as _moderation_os
import time as _moderation_time
import json as _moderation_json
import boto3 as _moderation_boto3
_moderation_table = _moderation_boto3.resource('dynamodb').Table(_moderation_os.environ['ADMIN_TABLE_NAME'])
def moderation_suspended(user):
    row = _moderation_table.get_item(Key={'pk':'USER#'+user,'sk':'STATE'}, ConsistentRead=True).get('Item', {})
    return bool(row.get('suspended') and (not row.get('until') or row['until'] > int(_moderation_time.time())))
