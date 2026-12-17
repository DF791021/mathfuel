import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requiresMysqlIdentity, verifiedMysqlOptions } from "../server/_core/mysqlIdentity.ts";

test("production always requires identity, preview remains explicitly unqualified", () => {
  assert.equal(requiresMysqlIdentity({VERCEL_ENV:"production",NODE_ENV:"test"}),true);
  assert.equal(requiresMysqlIdentity({NODE_ENV:"production"}),true);
  assert.equal(requiresMysqlIdentity({NODE_ENV:"production",VERCEL_ENV:"preview"}),false);
  assert.equal(requiresMysqlIdentity({NODE_ENV:"test",MATHFUEL_DB_TLS_IDENTITY:"required"}),true);
});

test("only independently pinned DNS, schema, user and CA can produce strict options", () => {
  const dir = mkdtempSync(join(tmpdir(),"mf-tls-unit-"));
  try {
    execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=Fictional Unit CA","-addext","basicConstraints=critical,CA:TRUE","-keyout",join(dir,"key"),"-out",join(dir,"ca")],{stdio:"ignore"});
    const env = {MATHFUEL_DB_EXPECTED_HOST:"db.mathfuel.test", MATHFUEL_DB_EXPECTED_SCHEMA:"mathfuel_fixture",
      MATHFUEL_DB_EXPECTED_USER:"mf_fixture", MATHFUEL_DB_TLS_CA_PEM:readFileSync(join(dir,"ca"),"utf8")};
    const uri = "mysql://mf_fixture:fictional%40password@db.mathfuel.test:3307/mathfuel_fixture";
    const o = verifiedMysqlOptions(uri,env);
    assert.equal(o.host,env.MATHFUEL_DB_EXPECTED_HOST); assert.equal(o.port,3307);
    assert.equal(o.password,"fictional@password");
    assert.equal(o.ssl.verifyIdentity,true); assert.equal(o.ssl.rejectUnauthorized,true);
    assert.equal(o.ssl.minVersion,"TLSv1.2"); assert.equal(o.multipleStatements,false);
    for (const invalid of [uri+"?ssl=false",uri+"?host=attacker.test",uri+"#x",uri.replace("db.mathfuel.test","wrong.mathfuel.test"),uri.replace("db.mathfuel.test","127.0.0.1"),uri.replace("mf_fixture","root"),uri.replace("mathfuel_fixture","another")]) {
      assert.throws(()=>verifiedMysqlOptions(invalid,env),/authenticated TLS configuration rejected/);
    }
    for (const override of [{MATHFUEL_DB_TLS_CA_PEM:""},{MATHFUEL_DB_TLS_CA_PEM:"fake"},{MATHFUEL_DB_TLS_CA_PEM:env.MATHFUEL_DB_TLS_CA_PEM+"private material"},{MATHFUEL_DB_EXPECTED_HOST:""},{NODE_TLS_REJECT_UNAUTHORIZED:"0"}]) {
      assert.throws(()=>verifiedMysqlOptions(uri,{...env,...override}),/authenticated TLS configuration rejected/);
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
});
