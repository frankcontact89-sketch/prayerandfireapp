"""Verify the application's deployed QA backend using synthetic users, not APNs."""
import json
from pathlib import Path
import secrets
from statistics import median
import time
from urllib.error import HTTPError
from urllib.request import build_opener, ProxyHandler, Request

root = Path('/workspaces/.pf-staging/backend')
env_path = root / '.env'
assert env_path.is_file() and env_path.stat().st_mode & 0o077 == 0
env = dict(line.split('=',1) for line in env_path.read_text().splitlines() if line and not line.startswith('#') and '=' in line)
assert env['SUPABASE_PUBLIC_URL'].startswith('https://') and env['SUPABASE_PUBLIC_URL'].endswith('.ts.net')
assert env['DISABLE_SIGNUP'] == 'true'
public_key, service_key = env['ANON_KEY'], env['SERVICE_ROLE_KEY']
assert public_key and service_key and public_key != service_key
base = 'http://127.0.0.1:18000'
http = build_opener(ProxyHandler({}))
users = []
def request(method, path, body=None, token=None, key=None):
    assert path.startswith('/') and not path.startswith('//')
    headers = {'apikey':key or public_key, 'Authorization':'Bearer '+(token or public_key), 'Content-Type':'application/json',
               'Prefer':'return=representation'}
    cmd = Request(base+path,method=method,headers=headers,data=None if body is None else json.dumps(body).encode())
    try:
        with http.open(cmd,timeout=10) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None
    except HTTPError as error:
        return error.code, None
def require(test, label):
    if not test:
        raise RuntimeError(label)
def make_user():
    password = secrets.token_urlsafe(24)
    username = 'qa-smoke-' + secrets.token_hex(9)
    email = username + '@example.com'
    status,data = request('POST','/auth/v1/admin/users', {'email':email,'password':password,'email_confirm':True,'user_metadata':{'username':username}},
                          token=service_key,key=service_key)
    require(status in (200,201) and data and data.get('id'),'Admin creation of a synthetic fixture failed')
    users.append(data['id'])
    status,auth = request('POST','/auth/v1/token?grant_type=password',{'email':email,'password':password})
    require(status == 200 and auth and auth['user']['id']==data['id'],'Isolated Auth password sign-in failed')
    return data['id'], auth['access_token']
try:
    a,b,c = [make_user() for _ in range(3)]
    elapsed=[]
    for _ in range(8):
        t=time.monotonic()
        status, inbox=request('POST','/rest/v1/rpc/community_group_inbox_summaries',{},token=a[1])
        require(status==200 and isinstance(inbox,list),'Community inbox API failed')
        elapsed.append((time.monotonic()-t)*1000)
    dm='/rest/v1/community_direct_messages'
    status,rows=request('POST',dm,{'recipient_id':b[0],'body':'Synthetic QA message'},token=a[1])
    require(status==201 and rows and rows[0]['sender_id']==a[0],'Authenticated message write failed')
    query=dm+'?id=eq.'+rows[0]['id']
    status,recipient=request('GET',query,token=b[1])
    require(status==200 and recipient and len(recipient)==1,'Recipient could not read message')
    require(request('GET',query,token=c[1])==(200,[]),'Unrelated account can read private message')
    controls='/rest/v1/rpc/prayer_room_controls'
    status,row=request('POST',controls,{'_room':'community-general'},token=a[1])
    require(status==200 and row and row.get('admin') is False and row.get('moderator') is False,'Ordinary call-controls permissions failed')
    status,_=request('POST','/rest/v1/rpc/prayer_room_moderate',{'_room':'community-general','_target':b[0],'_action':'remove'},token=a[1])
    require(status in (401,403),'Ordinary user was not denied moderation')
    devices='/rest/v1/user_push_tokens'
    fixture='synthetic-' + secrets.token_hex(20)
    status,data=request('POST',devices,{'user_id':a[0],'platform':'ios','token':fixture,'enabled':True},token=a[1])
    require(status==201 and data,'Push registration row write failed')
    device_query=devices+'?id=eq.'+data[0]['id']
    require(request('GET',device_query,token=b[1])==(200,[]),'Another fixture accessed a device registration')
    status, rows=request('PATCH',device_query,{'enabled':False},token=a[1])
    require(status==200 and rows and rows[0]['enabled'] is False,'On-device opt-out row update failed')
    print(f'Auth, private message isolation, call-control permissions and synthetic device registration passed; inbox API median {median(elapsed):.1f} ms (loopback only).')
finally:
    for uid in users:
        request('DELETE','/auth/v1/admin/users/'+uid,token=service_key,key=service_key)
