import {cp,mkdir,rm,writeFile} from 'node:fs/promises';
import {guestEnabled} from '../lib/policy.mjs';
await rm(new URL('../dist/',import.meta.url),{recursive:true,force:true});
await mkdir(new URL('../dist/',import.meta.url),{recursive:true});
if(guestEnabled()){
 await cp(new URL('../public/',import.meta.url),new URL('../dist/',import.meta.url),{recursive:true});
 await writeFile(new URL('../dist/sql-lab/deployment.js',import.meta.url), 'export const previewGateway = '+String(process.env.VERCEL_ENV==='preview')+';\n');
 console.log('GUEST_SQL_STATIC_BUILD_PASS');
}else{
 // No guest UI is emitted unless the independent release gate permits it.
 console.log('GUEST_SQL_STATIC_BUILD_DISABLED');
}
