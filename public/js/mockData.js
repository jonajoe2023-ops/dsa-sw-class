export const mockEvents = [
  {
    id: "lagos-tech-meetup",
    title: "Lagos Tech Meetup",
    city: "Lagos",
    venue: "Landmark Centre",
    startsAt: "2027-01-21T17:00:00Z",
    status: "published",
    tiers: [
      { id: "lagos-general", name: "General", priceCents: 250000, capacity: 80, sold: 25, seatsLeft: 55 },
      { id: "lagos-vip", name: "VIP", priceCents: 750000, capacity: 20, sold: 20, seatsLeft: 0 },
    ],
  },
  {
    id: "abuja-jazz-night",
    title: "Abuja Jazz Night",
    city: "Abuja",
    venue: "Unity Arts Hall",
    startsAt: "2027-01-14T19:30:00Z",
    status: "published",
    tiers: [
      { id: "abuja-balcony", name: "Balcony", priceCents: 400000, capacity: 40, sold: 40, seatsLeft: 0 },
    ],
  },
  {
    id: "lagos-design-summit",
    title: "Lagos Design Summit",
    city: "Lagos",
    venue: "Civic Innovation Hub",
    startsAt: "2027-02-04T09:00:00Z",
    status: "published",
    tiers: [
      { id: "design-standard", name: "Standard", priceCents: 600000, capacity: 120, sold: 36, seatsLeft: 84 },
      { id: "design-premium", name: "Premium", priceCents: 1000000, capacity: 30, sold: 8, seatsLeft: 22 },
    ],
  },
  {
    id: "port-harcourt-food-festival",
    title: "Port Harcourt Food Festival",
    city: "Port Harcourt",
    venue: "Garden City Grounds",
    startsAt: "2027-02-20T12:00:00Z",
    status: "published",
    tiers: [
      { id: "food-entry", name: "Entry", priceCents: 150000, capacity: 200, sold: 75, seatsLeft: 125 },
    ],
  },
];
