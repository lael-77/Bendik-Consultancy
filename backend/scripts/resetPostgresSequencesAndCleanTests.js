const { Client } = require('pg');

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  await client.connect();

  const tables = [
    'admins', 'announcements', 'buy_inquiries', 'client_requests',
    'clinic_purchase_requests', 'clinic_sale_requests', 'job_applications',
    'nurse_job_applications', 'nurse_recruitment_requests', 'payments',
    'pharmacy_purchase_requests', 'pharmacy_sale_requests',
    'recruitment_requests', 'sell_listings'
  ];

  for (const table of tables) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${table}`,
      [table]
    );
  }

  await client.query(`DELETE FROM client_requests WHERE email LIKE 'formtest%@invalid.test' OR "fullName" = 'Form Test'`);
  await client.query(`DELETE FROM pharmacy_purchase_requests WHERE email LIKE 'formtest%@invalid.test' OR "buyerName" = 'Form Test'`);
  await client.query(`DELETE FROM pharmacy_sale_requests WHERE email LIKE 'formtest%@invalid.test' OR "ownerName" = 'Form Test'`);
  await client.query(`DELETE FROM job_applications WHERE email LIKE 'formtest%@invalid.test' OR "fullName" = 'Form Test'`);
  await client.query(`DELETE FROM nurse_job_applications WHERE email LIKE 'formtest%@invalid.test' OR "fullName" = 'Form Test'`);
  await client.query(`DELETE FROM recruitment_requests WHERE email LIKE 'formtest%@invalid.test' OR "contactPerson" = 'Form Test'`);
  await client.query(`DELETE FROM nurse_recruitment_requests WHERE email LIKE 'formtest%@invalid.test' OR "contactPerson" = 'Form Test'`);
  await client.query(`DELETE FROM clinic_purchase_requests WHERE email LIKE 'formtest%@invalid.test' OR "buyerName" = 'Form Test'`);
  await client.query(`DELETE FROM clinic_sale_requests WHERE email LIKE 'formtest%@invalid.test' OR "ownerName" = 'Form Test'`);

  for (const table of tables) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${table}`,
      [table]
    );
  }

  await client.end();
  console.log('Sequences reset and form test rows cleaned');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
