#!/bin/sh
# throwaway test CA and a server cert for spike.test / other.test (baked into the spike image; nothing sensitive)
set -e
mkdir -p /spike/pki && cd /spike/pki
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 30 -subj "/CN=spike-ca" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout srv.key -out srv.csr -subj "/CN=spike.test" 2>/dev/null
printf 'subjectAltName=DNS:spike.test,DNS:other.test\n' > ext
openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out srv.crt -days 30 -extfile ext 2>/dev/null
