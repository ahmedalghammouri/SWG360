#!/bin/sh
# SWG360 API container start: apply the schema, load the demo plant on an empty
# database when SEED_DEMO=true, then start the API.
set -e
npx prisma db push --skip-generate
if [ "${SEED_DEMO:-false}" = "true" ]; then
  if node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.factory.count().then(n=>process.exit(n?0:1)).catch(()=>process.exit(1))"; then
    echo "Database already has data: demo seed skipped."
    npx ts-node --transpile-only prisma/upgrade.ts || echo "Demo plant upgrade did not complete; the API starts anyway."
  else
    echo "Empty database: loading the SWG360 demo plant..."
    npx ts-node --transpile-only prisma/seed.ts
  fi
fi
exec dumb-init node dist/main.js
