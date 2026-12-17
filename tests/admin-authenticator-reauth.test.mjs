import assert from "node:assert/strict";
import test from "node:test";
import {confirmOwnerPassword, keepAdminEnrollmentStep} from "../src/lib/admin-authenticator-reauth.mjs";

const owner = "owner-fixture";
const sessionFor = id => ({data:{user:{id},session:{user:{id}}},error:null});
const fixture = (id=owner, result=sessionFor(owner)) => {
  const calls=[];
  return {calls, auth:{
    getUser: async () => ({data:{user:{id,email:"owner@example.test",is_anonymous:false}},error:null}),
    signInWithPassword: async payload => {calls.push(payload); return result;},
  }};
};

test("password confirmation uses the current owner and newly entered password, not a legacy PIN or stored password",async()=>{
  const {auth,calls}=fixture();
  assert.equal(await confirmOwnerPassword(auth,owner,"new-password ",()=>true),true);
  assert.deepEqual(calls,[{email:"owner@example.test",password:"new-password "}]);
});

test("different account, stale request and failed Auth never establish enrollment readiness",async()=>{
  const foreign=fixture("other");
  assert.equal(await confirmOwnerPassword(foreign.auth,owner,"new-password",()=>true),false);
  assert.deepEqual(foreign.calls,[]);
  const current=fixture();
  let seen=0;
  assert.equal(await confirmOwnerPassword(current.auth,owner,"new-password",()=>++seen===1),false);
  assert.deepEqual(current.calls,[]);
  const wrongSession=fixture(owner,sessionFor("other"));
  assert.equal(await confirmOwnerPassword(wrongSession.auth,owner,"new-password",()=>true),false);
  const rejected=fixture(owner,{...sessionFor(owner),error:new Error("invalid password")});
  assert.equal(await confirmOwnerPassword(rejected.auth,owner,"old-password",()=>true),false);
});

test("only same-account Auth events may preserve the enrollment screen without preserving unlock",()=>{
  for(const event of ["SIGNED_IN","TOKEN_REFRESHED","MFA_CHALLENGE_VERIFIED"]){
    assert.equal(keepAdminEnrollmentStep(event,owner,owner),true);
    assert.equal(keepAdminEnrollmentStep(event,owner,"other"),false);
    assert.equal(keepAdminEnrollmentStep(event,owner,undefined),false);
  }
  for(const event of ["SIGNED_OUT","PASSWORD_RECOVERY","USER_UPDATED"]){
    assert.equal(keepAdminEnrollmentStep(event,owner,owner),false);
  }
});
