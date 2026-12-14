"""Only talks to the local, isolated Compose gateway on the authorized Codespace."""
import json, os, secrets, sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler
from urllib.parse import urlencode
from uuid import UUID

base='http://127.0.0.1:18000'
root=Path('/workspaces/.pf-staging')
config=root/'backend'/'.env'
credentials=root/'credentials'
out=credentials/'qa-test-accounts.json'
assert os.environ.get('CODESPACES')=='true' and (root/'schema.applied.sha').is_file()
assert config.stat().st_mode & 0o077 == 0
env=dict(line.split('=',1) for line in config.read_text().splitlines() if line and not line.startswith('#') and '=' in line)
assert env['SUPABASE_PUBLIC_URL'].startswith('https://') and env['SUPABASE_PUBLIC_URL'].endswith('.ts.net') and env['DISABLE_SIGNUP']=='true'
anon, admin = env['ANON_KEY'],env['SERVICE_ROLE_KEY']
http=build_opener(ProxyHandler({}))
def api(method,path,payload=None,user=None,service=False,prefer='return=representation'):
    assert path.startswith('/') and not path.startswith('//')
    token=admin if service else user or anon
    headers={'Content-Type':'application/json','apikey':admin if service else anon,'Authorization':'Bearer '+token,'Prefer':prefer}
    req=Request(base+path,data=None if payload is None else json.dumps(payload).encode(), headers=headers,method=method)
    try:
        with http.open(req,timeout=12) as response:
            raw=response.read()
            return response.status, json.loads(raw) if raw else None
    except HTTPError as exc:
        return exc.code,None
def must(response,statuses,label):
    s,d=response
    if s not in statuses: raise RuntimeError(label+' HTTP '+str(s))
    return d
def create(label):
    p=secrets.token_urlsafe(18)
    email='pf-'+label+'-'+secrets.token_hex(5)+'@example.com'
    data=must(api('POST','/auth/v1/admin/users',{'email':email,'password':p,'email_confirm':True,'user_metadata':{'username':'QA '+label}},service=True),(200,201),'Synthetic account setup')
    return {'id':str(UUID(data['id'])),'email':email,'password':p}
def login(user):
    data=must(api('POST','/auth/v1/token?grant_type=password',{'email':user['email'],'password':user['password']}),(200,),'Isolated login')
    assert data['user']['id']==user['id']
    return data['access_token']
def main(mode):
    credentials.mkdir(mode=0o700,exist_ok=True)
    os.chmod(credentials,0o700)
    if mode=='prepare':
        if out.is_file():
            existing=json.loads(out.read_text())
            assert len(existing)==2
            login(existing['iphone'])
            print('Previously created QA credentials verified; not duplicated.')
            return
        owned={}
        for role in ('iphone','peer'):
            owned[role]=create(role)
        for user in owned.values():
            must(api('POST','/rest/v1/community_access_requests',{'user_id':user['id'],'status':'approved'},service=True),(201,),'Synthetic access approval')
        data=must(api('POST','/rest/v1/community_groups',{'name':'Prayer Room QA','created_by':owned['iphone']['id']},service=True),(201,),'Private fixture group')
        group=data[0]['id']
        must(api('POST','/rest/v1/community_group_members',[
            {'group_id':group,'user_id':owned['iphone']['id'],'role':'owner'},
            {'group_id':group,'user_id':owned['peer']['id'],'role':'member'}
        ],service=True),(201,),'Fixture membership')
        with out.open('x') as f:
            os.fchmod(f.fileno(),0o600)
            json.dump(owned,f)
        login(owned['iphone'])
        print('Two synthetic QA accounts and private test room prepared.')
    elif mode=='check-device':
        owned=json.loads(out.read_text())
        uid=owned['iphone']['id']
        query=urlencode({'user_id':'eq.'+uid,'platform':'eq.ios','enabled':'eq.true','select':'id'})
        rows=must(api('GET','/rest/v1/user_push_tokens?'+query,service=True),(200,),'Device registration check')
        print('Enabled test iPhones registered:', len(rows))
    elif mode=='send-qa-push':
        owned=json.loads(out.read_text())
        uid=owned['iphone']['id']
        query=urlencode({'user_id':'eq.'+uid,'platform':'eq.ios','enabled':'eq.true','select':'id'})
        rows=must(api('GET','/rest/v1/user_push_tokens?'+query,service=True),(200,),'Device registration check')
        assert len(rows)==1, 'Expected exactly one enabled iPhone registered to the isolated QA account'
        bearer=login(owned['peer'])
        rows=must(api('POST','/rest/v1/community_direct_messages',{'recipient_id':uid,'body':'Prayer & Fire: prueba interna de notificaciones.'},user=bearer),(201,),'QA direct message')
        s,r=api('POST','/functions/v1/community-push',{'kind':'direct_message','message_id':rows[0]['id']},user=bearer)
        print('QA push request HTTP',s,'; delivery awaits physical confirmation')
    else:
        raise RuntimeError('Unsupported QA operation')
if __name__=='__main__':
    main(sys.argv[1])
