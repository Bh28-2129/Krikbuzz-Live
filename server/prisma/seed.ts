import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { DEMO_MATCH_ID, DEMO_TEAMS } from '@krikbuzz/shared';

const prisma = new PrismaClient();

async function main() {
  const demoMatchId = process.env.DEMO_MATCH_ID || DEMO_MATCH_ID;
  const totalOvers = Number(process.env.DEMO_MATCH_OVERS || 20);

  await prisma.match.upsert({
    where: { id: demoMatchId },
    update: {},
    create: {
      id: demoMatchId,
      title: `${DEMO_TEAMS.home.name} vs ${DEMO_TEAMS.away.name}`,
      teamA: DEMO_TEAMS.home.name,
      teamAShort: DEMO_TEAMS.home.shortName,
      teamAColor: DEMO_TEAMS.home.color,
      teamB: DEMO_TEAMS.away.name,
      teamBShort: DEMO_TEAMS.away.shortName,
      teamBColor: DEMO_TEAMS.away.color,
      totalOvers,
      status: 'live',
      currentInnings: 1,
      lastSeq: 0,
      innings: {
        create: {
          inningsNumber: 1,
          battingTeam: DEMO_TEAMS.home.name,
          bowlingTeam: DEMO_TEAMS.away.name,
        },
      },
    },
  });

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME?.trim() || 'Match Admin';

  if (adminEmail && adminPassword) {
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.user.upsert({
      where: { email: adminEmail },
      update: { name: adminName, role: 'admin', passwordHash },
      create: {
        email: adminEmail,
        name: adminName,
        passwordHash,
        role: 'admin',
      },
    });
    console.log(`Seeded admin account: ${adminEmail}`);
  } else {
    console.log('ADMIN_EMAIL / ADMIN_PASSWORD not set; skipped admin seed.');
  }

  console.log(`Seeded demo match: ${demoMatchId}`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
