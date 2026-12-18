import {cp,mkdir,rm} from 'node:fs/promises';
import {guestEnabled} from '../lib/policy.mjs';
await rm(new URL('../dist/',import.meta.url),{recursive:true,force:true});
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});
if(guestEnabled()){
 await cp(new URL('../public/',import.meta.url),new URL('../dist/',import.meta.url),{recursive:true});
 console.log('GUEST_SQL_STATIC_BUILD_PASS');
}else{
 // No guest UI is emitted unless the independent release gate permits it.
 console.log('GUEST_SQL_STATIC_BUILD_DISABLED');
}
