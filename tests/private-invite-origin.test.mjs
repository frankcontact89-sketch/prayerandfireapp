import assert from "node:assert/strict";
import test from "node:test";
import {officialPrivateInviteReceiver,resolvePrivateInviteReceiver} from "../src/components/community/privateInviteOrigin.ts";
test("private links remain disabled by default and only recognize the exact official receiver path",()=>{
  for(const value of [undefined,"","https://prayerandfire.app","https://prayerandfire.org","https://prayerandfire.org/","https://www.prayerandfire.org/invitation/","http://prayerandfire.org/invitation/","https://prayerandfire.org/invitation/?redirect=1","https://prayerandfire.org/invitation/#token","https://other.example/invitation/"]) assert.equal(resolvePrivateInviteReceiver(value),undefined);
  assert.equal(resolvePrivateInviteReceiver(officialPrivateInviteReceiver),"https://prayerandfire.org/invitation/");
  const invite=new URL(resolvePrivateInviteReceiver(officialPrivateInviteReceiver));
  invite.hash="group-invite=fixture";
  assert.equal(invite.href,"https://prayerandfire.org/invitation/#group-invite=fixture");
});
