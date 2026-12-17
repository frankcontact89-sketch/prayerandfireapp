/** Single bounded retry source for timer, online and native foreground events. */
export function createPrayerReconnectGate(maxAutomatic=5){
  let pending=false;
  let attempts=0;
  return {
    fail(recoverable:boolean){ pending=recoverable; },
    joined(){ pending=false; attempts=0; },
    beginning(){ pending=false; },
    delay(){ return Math.min(2000*2**attempts,15000); },
    automatic(online:boolean){
      if(!online||!pending||attempts>=maxAutomatic)return false;
      pending=false;
      attempts++;
      return true;
    },
    manual(){ pending=false; attempts=0; },
  };
}
