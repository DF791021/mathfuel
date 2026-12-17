// Disposable CI only: exact application pool path, actual MySQL TLS handshake.
// No deployment variables/secrets or server other than the fixed fixture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPool } from "mysql2";
import { createUtcMysqlPool } from "../server/_core/mysql.ts";
if(process.env.GITHUB_ACTIONS!=="true" || !process.env.MATHFUEL_TLS_FIXTURE_DIR) throw Error("Disposable CI only");
const dir=process.env.MATHFUEL_TLS_FIXTURE_DIR;
const good="db-good.mathfuel.test", wrong="db-wrong.mathfuel.test";
function uri(host){return "mysql://mf_tls_fixture:fixture_only_password@"+host+":3307/mathfuel_tls_fixture";}
function options(host,ca="ca.pem"){return {
  NODE_ENV:"test",MATHFUEL_DB_TLS_IDENTITY:"required",MATHFUEL_DB_EXPECTED_HOST:host,
  MATHFUEL_DB_EXPECTED_SCHEMA:"mathfuel_tls_fixture",MATHFUEL_DB_EXPECTED_USER:"mf_tls_fixture",
  MATHFUEL_DB_TLS_CA_PEM:readFileSync(dir+"/"+ca,"utf8"),
};}
const goodPool=createUtcMysqlPool(uri(good),options(good)).promise();
try{
  const [[cipher]]=await goodPool.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  assert(cipher.Value && cipher.Value.length>0,"encrypted session");
  const [[zone]]=await goodPool.query("SELECT @@session.time_zone AS zone");
  assert.equal(zone.zone,"+00:00");
  console.log("MYSQL_TLS_IDENTITY_MATCH_PASS");
}finally{await goodPool.end();}
for(const [label,host,ca,expected] of [
  ["HOSTNAME",wrong,"ca.pem",/ERR_TLS_CERT_ALTNAME_INVALID|not match|altnames|hostname/i],
  ["UNTRUSTED_CA",good,"other-ca.pem",/UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT|unable to verify|self.signed/i],
]){
  const pool=createUtcMysqlPool(uri(host),options(host,ca)).promise();
  try{await assert.rejects(pool.query("SELECT 1"), e=>expected.test(String(e.code)+" "+e.message));}
  finally{await pool.end();}
  console.log("MYSQL_TLS_REJECT_"+label+"_PASS");
}
const plain=createPool({uri:uri(good)}).promise();
try{await assert.rejects(plain.query("SELECT 1"),e=>e.code==="ER_SECURE_TRANSPORT_REQUIRED"||/insecure transport|secure transport/i.test(e.message));}
finally{await plain.end();}
console.log("MYSQL_TLS_REJECT_PLAINTEXT_PASS");
