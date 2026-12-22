const fs = require('fs');
const { Client } = require('pg');

const dumpPath = process.argv[2];
const connectionString = process.env.DATABASE_URL;

if (!dumpPath || !connectionString) {
  throw new Error('Usage: DATABASE_URL="..." node migrateMySqlDumpToPostgres.js <dump.sql>');
}

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function convertColumnLine(line) {
  let converted = line.trim();
  converted = converted.replace(/`([^`]+)`/g, (_, name) => quoteIdentifier(name));
  converted = converted.replace(/\bint(?:\(\d+\))?\s+NOT NULL\b/i, 'integer NOT NULL');
  converted = converted.replace(/\bint(?:\(\d+\))?\s+DEFAULT\b/i, 'integer DEFAULT');
  converted = converted.replace(/\bint(?:\(\d+\))?\b/i, 'integer');
  converted = converted.replace(/\bbigint(?:\(\d+\))?\s+unsigned\b/i, 'bigint');
  converted = converted.replace(/\btinyint\(1\)\b/i, 'boolean');
  converted = converted.replace(/\btinyint(?:\(\d+\))?\b/i, 'smallint');
  converted = converted.replace(/\bsmallint(?:\(\d+\))?\b/i, 'smallint');
  converted = converted.replace(/smallint\(\d+\)/gi, 'smallint');
  converted = converted.replace(/\bdouble(?:\(\d+(?:,\d+)?\))?\b/i, 'double precision');
  converted = converted.replace(/\bfloat(?:\(\d+(?:,\d+)?\))?\b/i, 'real');
  converted = converted.replace(/\bdatetime\b/i, 'timestamp');
  converted = converted.replace(/\btimestamp\b/i, 'timestamp');
  converted = converted.replace(/\b(longtext|mediumtext|longblob|mediumblob)\b/i, 'text');
  converted = converted.replace(/\b(enum\([^)]*\)|set\([^)]*\))\b/i, 'text');
  converted = converted.replace(/\bAUTO_INCREMENT\b/i, '');
  converted = converted.replace(/\s+ON UPDATE\s+(?:CURRENT_TIMESTAMP(?:\(\))?|[^,\s]+)/gi, '');
  converted = converted.replace(/\s+/g, ' ').trim();
  converted = converted.replace(/,?\s*COLLATE\s+\w+(_\w+)?/gi, '');
  converted = converted.replace(/,\s*$/, '');
  return converted;
}

function convertCreateTable(sql) {
  const match = sql.match(/CREATE TABLE `([^`]+)` \(([\s\S]*?)\) ENGINE=[^;]+;/i);
  if (!match) return null;

  const tableName = match[1];
  const body = match[2];
  const lines = body.split(/\n/).map(line => line.trim()).filter(Boolean);
  const convertedLines = [];

  for (const line of lines) {
    if (/^UNIQUE KEY/i.test(line)) {
      const columns = line.match(/\(([^)]+)\)/);
      if (columns) {
        const convertedColumns = columns[1].replace(/`([^`]+)`/g, (_, name) => quoteIdentifier(name));
        convertedLines.push(`UNIQUE (${convertedColumns})`);
      }
      continue;
    }

    if (/^KEY/i.test(line)) {
      continue;
    }

    if (/^(PRIMARY KEY|CONSTRAINT)/i.test(line)) {
      let converted = line.replace(/`([^`]+)`/g, (_, name) => quoteIdentifier(name));
      converted = converted.replace(/,+\s*$/, '').replace(/,\s*\)$/, ')');
      convertedLines.push(converted);
      continue;
    }

    let converted = convertColumnLine(line);
    if (/^"id"\s+integer/i.test(converted) && /AUTO_INCREMENT/i.test(sql)) {
      converted = converted.replace(/^"id"\s+integer/i, '"id" SERIAL');
    }
    convertedLines.push(converted);
  }

  return `CREATE TABLE ${quoteIdentifier(tableName)} (\n  ${convertedLines.join(',\n  ')}\n);`;
}

function convertInsertStatement(statement) {
  let converted = statement.replace(/`([^`]+)`/g, (_, name) => quoteIdentifier(name));
  converted = converted.replace(/\\'/g, "''");
  converted = converted.replace(/\\n/g, '\n');
  converted = converted.replace(/\\\\/g, '\\');
  return converted;
}

async function main() {
  const dump = fs.readFileSync(dumpPath, 'utf8');
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false }
  });

  await client.connect();

  const createMatches = [...dump.matchAll(/CREATE TABLE `[^`]+` \([\s\S]*?\) ENGINE=[^;]+;/gi)];
  for (const match of createMatches) {
    const sql = convertCreateTable(match[0]);
    if (!sql) continue;
    const tableMatch = sql.match(/^CREATE TABLE "([^"]+)"/);
    if (!tableMatch) continue;
    await client.query(`DROP TABLE IF EXISTS ${quoteIdentifier(tableMatch[1])} CASCADE`);
    try {
      await client.query(sql);
    } catch (error) {
      console.error(`Failed to create table ${tableMatch[1]}`);
      console.error(sql);
      throw error;
    }
  }

  const insertRegex = /^INSERT INTO `([^`]+)`(?: `[^`]+`)? VALUES.*;\r?$/gim;
  let insertMatch;
  while ((insertMatch = insertRegex.exec(dump)) !== null) {
    try {
      await client.query(convertInsertStatement(insertMatch[0]));
    } catch (error) {
      console.error(`Failed to import table ${insertMatch[1]}`);
      throw error;
    }
  }

  await client.end();
  console.log(`Imported ${createMatches.length} table schemas and dump data.`);
}

main().catch(async error => {
  console.error(error);
  process.exit(1);
});
