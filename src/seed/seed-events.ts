import "reflect-metadata";
import "../../env";
import { getDatabaseConnection } from "../db/db";
import { SeminarEvent } from "../entity/common/seminar-event";

const AMA_VENUE = {
  venueName: "Ahmedabad Management Association (AMA)",
  venueAddress:
    "ATIRA Campus, Dr. Vikram Sarabhai Marg, IIM Road, Vastrapur, Ahmedabad, Gujarat 380015",
};

const events: Partial<SeminarEvent>[] = [
  {
    id: "ahmedabad-19-dec-2026",
    title: "Financial Problems & Survival Strategies of Businesses in India",
    days: 1,
    startDate: "2026-12-19",
    endDate: "2026-12-19",
    time: "9:00 AM – 5:00 PM",
    city: "Ahmedabad",
    country: "India",
    region: "India",
    ...AMA_VENUE,
    currency: "INR",
    price: 2999,
    groupPrice: 2599,
    groupMinSize: 3,
  },
  {
    id: "hanoi-23-jan-2027",
    title: "Cash Flow, Capital & Resilience: Financial Mastery for Businessmen",
    days: 2,
    startDate: "2027-01-23",
    endDate: "2027-01-24",
    time: "9:30 AM – 6:15 PM",
    city: "Hanoi",
    country: "Vietnam",
    region: "International",
    venueName: "FTE Ba Dinh",
    venueAddress:
      "268 Buoi Street, Ngoc Ha Ward, Ba Dinh District, Hanoi, Vietnam",
    currency: "USD",
    price: 449,
    groupPrice: 425,
    groupMinSize: 3,
  },
  {
    id: "malaysia-20-feb-2027",
    title: "Systems, Technology & Financial Mastery",
    days: 2,
    startDate: "2027-02-20",
    endDate: "2027-02-21",
    time: "9:30 AM – 6:15 PM",
    city: "Malaysia",
    country: "Malaysia",
    region: "International",
    venueName: null,
    venueAddress: null,
    currency: "USD",
    price: 449,
    groupPrice: 425,
    groupMinSize: 3,
  },
  {
    id: "singapore-27-mar-2027",
    title: "Smart Operations & Practical AI for Modern Businesses",
    days: 2,
    startDate: "2027-03-27",
    endDate: "2027-03-28",
    time: "9:30 AM – 6:15 PM",
    city: "Singapore",
    country: "Singapore",
    region: "International",
    venueName: null,
    venueAddress: null,
    currency: "USD",
    price: 499,
    groupPrice: 475,
    groupMinSize: 3,
  },
  {
    id: "China-27-mar-2027",
    title: "Smart Operations & Practical AI for Modern Businesses",
    days: 2,
    startDate: "2027-03-27",
    endDate: "2027-03-28",
    time: "9:30 AM – 6:15 PM",
    city: "Singapore",
    country: "Singapore",
    region: "International",
    venueName: null,
    venueAddress: null,
    currency: "USD",
    price: 499,
    groupPrice: 475,
    groupMinSize: 3,
  },
];

const seed = async () => {
  // Prevent accidentally seeding an external database.
  // const requiredVariables = [
  //   "DB_HOST",
  //   "DB_PORT",
  //   "DB_USER",
  //   "DB_PASSWORD",
  //   "DB_NAME",
  // ];

  const requiredVariables = [
    "EVENTS_DB_HOST",
    "DB_PORT",
    "EVENTS_DB_USER_NAME",
    "EVENTS_DB_PASSWORD",
    "EVENTS_DB_DATABASE_NAME",
  ];


  for (const variable of requiredVariables) {
    if (!process.env[variable]) {
      throw new Error(`Missing hosted database variable: ${variable}`);
    }
  }

  const dbConnection = await getDatabaseConnection(
    process.env.EVENTS_DOMAIN
  );

  try {
    const eventRepo = dbConnection.getRepository(SeminarEvent);

    let inserted = 0;
    let skipped = 0;

    for (const event of events) {
      const existingEvent = await eventRepo.findOneBy({
        id: event.id,
      });

      if (existingEvent) {
        console.log(`Skipping existing event: ${event.id}`);
        skipped++;
        continue;
      }

      await eventRepo.save({
        ...event,
        createdBy: "seed",
        createdOn: new Date(),
      });

      console.log(`Inserted event: ${event.id}`);
      inserted++;
    }

    console.log(
      `Seed completed: ${inserted} inserted, ${skipped} skipped.`
    );
  } finally {
    await dbConnection.destroy();
  }
};

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
