from ttu_membership import require_member, MembershipError, failure, verified_ttu_attributes
import os,json,uuid,time,logging,base64,hashlib
from datetime import datetime,timezone,timedelta
import boto3
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError
D=boto3.resource('dynamodb'); C=boto3.client('cognito-idp'); DB=boto3.client('dynamodb')
A=D.Table(os.environ['ADMIN_TABLE_NAME']); L=D.Table(os.environ['LISTINGS_TABLE_NAME']); T=D.Table(os.environ['SUPPORT_TABLE_NAME']); P=D.Table(os.environ['PROFILES_TABLE_NAME']); POOL=os.environ['USER_POOL_ID']; S=TypeSerializer(); S3=boto3.client('s3'); MEDIA=os.environ.get('MEDIA_BUCKET_NAME')
def av(x): return {k:S.serialize(v) for k,v in x.items()}
def out(n,x): return {'statusCode':n,'headers':{'Content-Type':'application/json','Cache-Control':'no-store'},'body':json.dumps(x,default=str)}
def now(): return datetime.now(timezone.utc).isoformat()
def get(t,k): return t.get_item(Key=k,ConsistentRead=True).get('Item')
def uid(x): return str(uuid.UUID(x))
def groups(username):
 return {g['GroupName'] for page in C.get_paginator('admin_list_groups_for_user').paginate(UserPoolId=POOL,Username=username) for g in page['Groups']}
def audit(actor,action,target,reason):
 return {'Put':{'TableName':A.name,'Item':av({'pk':'AUDIT','sk':now()+'#'+str(uuid.uuid4()),'actor':actor,'action':action,'target':target,'reason':reason})}}
def put(row): return {'Put':{'TableName':A.name,'Item':av(row)}}
def transact(*ops): DB.transact_write_items(TransactItems=list(ops))
def text(b,k,limit=2000):
 v=b.get(k,''); assert isinstance(v,str) and 0<len(v.strip())<=limit; return v.strip()
def cursor(q): return json.loads(base64.urlsafe_b64decode(q['cursor']).decode()) if q.get('cursor') else None
def page(t,q,**kw):
 c=cursor(q)
 if c: kw['ExclusiveStartKey']=c
 r=t.query(Limit=20,**kw); k=r.get('LastEvaluatedKey'); return {'items':r['Items'],'cursor':base64.urlsafe_b64encode(json.dumps(k).encode()).decode() if k else ''}
def scan_rows(table, projection, names=None):
 args={'ProjectionExpression':projection}
 if names: args['ExpressionAttributeNames']=names
 for _ in range(100):
  result=table.scan(**args)
  yield from result['Items']
  if not result.get('LastEvaluatedKey'): return
  args['ExclusiveStartKey']=result['LastEvaluatedKey']
 raise RuntimeError('Statistics scan limit exceeded')
STATS_KEY={'pk':'SYSTEM','sk':'STATISTICS'}
def statistics():
 stamp=int(time.time()); cached=get(A,STATS_KEY) or {}
 if cached.get('freshUntil',0)>stamp: return cached['result']
 try:
  A.update_item(Key=STATS_KEY,UpdateExpression='SET leaseUntil=:lease',ConditionExpression='attribute_not_exists(leaseUntil) OR leaseUntil < :now',ExpressionAttributeValues={':lease':stamp+45,':now':stamp})
 except ClientError as err:
  if err.response['Error']['Code']!='ConditionalCheckFailedException': raise
  if 'result' in cached: return {**cached['result'],'stale':True}
  return {'activity':[],'health':{},'stale':True}
 result=compute_statistics()
 A.put_item(Item={**STATS_KEY,'result':result,'freshUntil':int(time.time())+300,'leaseUntil':0})
 return result

def token_key(token):
 return {'pk':'MFA#'+hashlib.sha256(token.encode()).hexdigest(),'sk':'PROOF'}
def complete_mfa(b):
 username=text(b,'username',254); session=text(b,'session',8192); code=text(b,'code',6)
 if len(code)!=6 or not code.isascii() or not code.isdigit(): return out(400,{'message':'Enter six digits.'})
 try:
  r=C.respond_to_auth_challenge(ClientId=os.environ['USER_POOL_CLIENT_ID'],ChallengeName='SOFTWARE_TOKEN_MFA',Session=session,ChallengeResponses={'USERNAME':username,'SOFTWARE_TOKEN_MFA_CODE':code})
  result=r['AuthenticationResult']; token=result['AccessToken']; user=C.get_user(AccessToken=token)
  verified_ttu_attributes(user)
  if 'Administrators' in groups(user['Username']):
   sub=next(x['Value'] for x in user['UserAttributes'] if x['Name']=='sub')
   A.put_item(Item={**token_key(token),'actor':sub,'expires_at':int(time.time())+int(result['ExpiresIn'])})
  return out(200,{'AuthenticationResult':result})
 except MembershipError as e: return failure(e)
 except (ClientError,KeyError,StopIteration): return out(401,{'message':'Verification failed. Sign in again and retry.'})

def compute_statistics():
 today=datetime.now(timezone.utc).date()
 days={(today-timedelta(days=i)).isoformat():{'date':(today-timedelta(days=i)).isoformat(),'users':0,'listings':0} for i in range(29,-1,-1)}
 health={}; result={'users':None,'activeListings':None,'openReports':None,'suspendedUsers':None}
 suspended=set()
 try:
  for row in scan_rows(A,'pk,sk,suspended,#u',{'#u':'until'}):
   if row['pk'].startswith('USER#') and row['sk']=='STATE' and row.get('suspended') and (not row.get('until') or row['until']>time.time()): suspended.add(row['pk'][5:])
  result['suspendedUsers']=len(suspended); health['Moderation database']='Responding'
 except Exception: logging.exception('Moderation stats'); health['Moderation database']='Unavailable'
 try:
  count=0
  for page in C.get_paginator('list_users').paginate(UserPoolId=POOL):
   for user in page['Users']:
    count+=1; day=user['UserCreateDate'].astimezone(timezone.utc).date().isoformat()
    if day in days: days[day]['users']+=1
  result['users']=count; health['Authentication directory']='Responding'
 except Exception: logging.exception('User stats'); health['Authentication directory']='Unavailable'
 try:
  count=0
  for row in scan_rows(L,'#s,seller_id,created_at',{'#s':'status'}):
   if row.get('status')=='active' and row.get('seller_id') not in suspended: count+=1
   day=row.get('created_at','')[:10]
   if day in days: days[day]['listings']+=1
  if result['suspendedUsers'] is not None: result['activeListings']=count
  health['Listings database']='Responding'
 except Exception: logging.exception('Listing stats'); health['Listings database']='Unavailable'
 try:
  result['openReports']=sum(1 for row in scan_rows(T,'pk,sk,#s',{'#s':'status'}) if row['sk'].startswith('T#') and row.get('status') in ('submitted','reviewing'))
  health['Support database']='Responding'
 except Exception: logging.exception('Support stats'); health['Support database']='Unavailable'
 result['activity']=list(days.values()) if result['users'] is not None and health.get('Listings database')=='Responding' else []
 result['health']=health
 return result

def handler(e,ctx):
 try:
  cl=e.get('requestContext',{}).get('authorizer',{}).get('jwt',{}).get('claims',{}); route=e.get('routeKey'); q=e.get('queryStringParameters') or {}; b=json.loads(e.get('body') or '{}'); username=cl.get('username')
  if route=='POST /admin/mfa-complete': return complete_mfa(b)
  if cl.get('token_use')!='access' or not cl.get('sub'): return out(401,{'message':'Please sign in again.'})
  member=require_member(e); actor=uid(cl['sub'])
  if route=='GET /marketplace/notices':
   return out(200,{'announcements':page(A,{},KeyConditionExpression=Key('pk').eq('ANNOUNCEMENT'),ScanIndexForward=False)['items'],'warnings':page(A,{},KeyConditionExpression=Key('pk').eq('WARNING#'+actor),ScanIndexForward=False)['items']})
  if not username or not C.admin_get_user(UserPoolId=POOL,Username=username)['Enabled'] or 'Administrators' not in groups(username): return out(403,{'message':'Administrator access required.'})
  if os.environ.get('ENFORCE_ADMIN_MFA','true').lower()=='true':
   header=next((v for k,v in (e.get('headers') or {}).items() if k.lower()=='authorization'),'')
   token=header[7:] if header.lower().startswith('bearer ') else ''
   proof=get(A,token_key(token)) if token else None
   if not proof or proof.get('actor')!=actor or proof.get('expires_at',0)<=time.time(): return out(403,{'message':'Administrator MFA required. Sign out and sign in again.'})
   live=member['live']
   if 'SOFTWARE_TOKEN_MFA' not in live.get('UserMFASettingList',[]): return out(403,{'message':'Administrator authenticator required.'})
  if route=='GET /admin/session': return out(200,{'administrator':True})
  if route=='GET /admin/stats': return out(200,statistics())
  if route=='GET /admin/users':
   search=q.get('email','').strip().lower(); assert len(search)<=254 and '"' not in search and '\\' not in search
   args={'UserPoolId':POOL,'Limit':20};
   if search: args['Filter']='email ^= "'+search+'"'
   if q.get('cursor'): args['PaginationToken']=q['cursor']
   r=C.list_users(**args); rows=[]
   for u in r['Users']:
    a={x['Name']:x['Value'] for x in u['Attributes']}; sub=a.get('sub'); rows.append({'id':sub,'email':a.get('email'),'enabled':u['Enabled'],'moderation':get(A,{'pk':'USER#'+sub,'sk':'STATE'}) or {}})
   return out(200,{'items':rows,'cursor':r.get('PaginationToken','')})
  if route=='GET /admin/tickets': return out(200,page(T,q,IndexName='queue-index',KeyConditionExpression=Key('queuePk').eq('QUEUE'),ScanIndexForward=False))
  if route=='GET /admin/audit': return out(200,page(A,q,KeyConditionExpression=Key('pk').eq('AUDIT'),ScanIndexForward=False))
  if route=='GET /admin/listing':
   row=get(L,{'listing_id':uid(q.get('id',''))});
   if not row: return out(404,{'message':'Listing not found.'})
   keys=row.get('photo_keys') or []; thumbnail=None
   if MEDIA and keys and isinstance(keys[0],str) and keys[0].startswith('listing-photos/'+row['seller_id']+'/'+row['listing_id']+'/'):
    thumbnail=S3.generate_presigned_url('get_object',Params={'Bucket':MEDIA,'Key':keys[0]},ExpiresIn=300)
   return out(200,{'item':row,'thumbnail':thumbnail})
  if route!='POST /admin/action': return out(404,{'message':'Page not found.'})
  action=b.get('action'); reason=text(b,'reason'); target=b.get('target','')
  if action in ('suspend','reinstate','warn'):
   target=uid(target); assert target!=actor
   users=C.list_users(UserPoolId=POOL,Filter='sub = "'+target+'"')['Users']; assert len(users)==1
   if 'Administrators' in groups(users[0]['Username']): return out(409,{'message':'Administrator accounts cannot be moderated here.'})
   if action=='warn': row={'pk':'WARNING#'+target,'sk':now()+'#'+str(uuid.uuid4()),'message':reason}
   else:
    days=b.get('days',0); assert type(days)==int and 0<=days<=365
    row={'pk':'USER#'+target,'sk':'STATE','suspended':action=='suspend','until':int(time.time())+days*86400 if days and action=='suspend' else 0,'reason':reason,'updatedAt':now()}
   transact(put(row),audit(actor,action,target,reason))
  elif action in ('remove','restore'):
   target=uid(target); old=get(L,{'listing_id':target}); assert old
   status=old['status']; assert status in (('active','sold') if action=='remove' else ('removed',))
   new='removed' if action=='remove' else old.get('previous_status','active'); assert new in ('active','sold','removed')
   op={'Update':{'TableName':L.name,'Key':av({'listing_id':target}),'UpdateExpression':'SET #s=:new, category_status=:cat, previous_status=:prev, updated_at=:stamp','ConditionExpression':'#s=:old AND updated_at=:version','ExpressionAttributeNames':{'#s':'status'},'ExpressionAttributeValues':av({':new':new,':cat':old['category']+'#'+new,':prev':status,':stamp':now(),':old':status,':version':old['updated_at']})}}
   transact(op,audit(actor,action,target,reason))
  elif action=='ticket':
   pk=text(b,'pk',100); sk=text(b,'sk',150); assert pk.startswith('U#') and sk.startswith('T#'); status=b.get('status'); assert status in ('submitted','reviewing','resolved','dismissed')
   op={'Update':{'TableName':T.name,'Key':av({'pk':pk,'sk':sk}),'UpdateExpression':'SET #s=:s, adminResponse=:r','ConditionExpression':'attribute_exists(pk)','ExpressionAttributeNames':{'#s':'status'},'ExpressionAttributeValues':av({':s':status,':r':reason})}}
   transact(op,audit(actor,action,sk,reason))
  elif action=='announce': transact(put({'pk':'ANNOUNCEMENT','sk':now()+'#'+str(uuid.uuid4()),'title':text(b,'title',100),'message':reason}),audit(actor,action,'marketplace',reason))
  else: return out(400,{'message':'Invalid action.'})
  return out(200,{'saved':True})
 except MembershipError as e: return failure(e)
 except (ValueError,TypeError,AssertionError,KeyError): return out(400,{'message':'Check the information and try again.'})
 except ClientError as err:
  logging.exception('Admin request failed'); return out(409 if err.response['Error']['Code']=='TransactionCanceledException' else 500,{'message':'Unable to complete the request. Refresh and try again.'})
 except Exception:
  logging.exception('Admin request failed'); return out(500,{'message':'Unable to complete the request.'})
lambda_handler=handler
