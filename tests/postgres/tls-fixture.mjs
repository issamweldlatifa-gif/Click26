import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Ephemeral, test-only certificate authority and identities; never committed.
export function createTestCertificates() {
  const dir=mkdtempSync(join(tmpdir(),'c26-test-tls-'));
  const file=(name)=>join(dir,name);
  const openssl=(...args)=>execFileSync('openssl',args,{stdio:'ignore'});
  openssl('req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-days','1','-subj','/CN=C26 Test CA','-keyout',file('ca.key'),'-out',file('ca.crt'));
  function make(name,extension) {
    writeFileSync(file(`${name}.ext`),extension);
    openssl('req','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-subj',`/CN=${name}`,'-keyout',file(`${name}.key`),'-out',file(`${name}.csr`));
    openssl('x509','-req','-in',file(`${name}.csr`),'-CA',file('ca.crt'),'-CAkey',file('ca.key'),'-CAcreateserial','-days','1','-extfile',file(`${name}.ext`),'-out',file(`${name}.crt`));
  }
  make('commerce','subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n');
  make('fin','extendedKeyUsage=clientAuth\n');
  make('other','extendedKeyUsage=clientAuth\n');
  return {file,read:(name)=>readFileSync(file(name)),cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
