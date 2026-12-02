import 'dotenv/config'
import { ensureClickHouse } from '@/lib/clickhouse/ensure'

async function main() {
  await ensureClickHouse()
  console.log('ClickHouse setup complete')
}

main().catch((err) => {
  console.error('ClickHouse setup failed', err)
  process.exit(1)
})
