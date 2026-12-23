// Survey options, emission factors and reduction guidance for CO2 Counter
// (Prototype 2). Ported verbatim from the Base44 prototype so the numbers
// and wording match it exactly. Loaded before app.js as a plain script.
(function () {
  "use strict";

  // Default answers for a fresh survey.
  const DEFAULT_SURVEY = {
  "meals": {
    "diet": "",
    "eatOut": 0,
    "foodWaste": "low"
  },
  "commute": {
    "distance": 10
  },
  "car": {
    "owns": ""
  },
  "cars": [],
  "extraTravel": [],
  "longTrips": [],
  "flights": [],
  "energy": {
    "electricityKwh": 200,
    "gasKwh": 800,
    "greenTariff": false,
    "household": 2
  },
  "water": {
    "liters": 4000
  },
  "pets": {
    "dogs": 0,
    "cats": 0
  },
  "banking": {
    "amount": 5000,
    "bank": "",
    "pensionPot": 0,
    "pensionProvider": ""
  }
};

  const DAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun"
];
  const WEEKS_PER_YEAR = 4.33 * 12; // matches the Base44 monthly figures x12
  // A typical UK resident's answers to this survey, so the "UK average"
  // comparison runs through the same factors and covers only what the
  // survey measures (no shopping, services, coffee, alcohol...). Banking
  // and pensions are left out of the comparison: there's no reliable
  // per-person UK figure for savings by bank or pension provider.
  //  - Home energy: Ofgem typical consumption (2,500 kWh electricity,
  //    9,500 kWh gas a year, 2026 revision), 2.4 people per household
  //    (ONS mid-2024: 69.3m people / 28.6m households).
  //  - Water: 140 L per person per day (Consumer Council for Water, 2023).
  //  - Commuting: 1,007 miles per person per year (DfT National Travel
  //    Survey 2024), about 3/4 by car (NTS: 76% of all miles are by car),
  //    modelled as a 3.1 km trip each weekday, four days by car, one by
  //    train.
  //  - Flights: 80.9m of the 91.5m visits abroad by UK residents in 2024
  //    were by air (ONS Travel trends 2024, Table 4, as corrected Sept
  //    2026), for 69.3m people: about 1.17 return flights each, modelled
  //    as London-Barcelona and back in economy.
  //  - Pets: 15.5m dogs and 13.1m cats (UK Pet Food 2026) for 69.3m people.
  //  - Food: Defra Family Food 2023/24, household purchases per person per
  //    week: chicken & poultry 230 g, pork incl. bacon, ham & sausages
  //    137 g, fish 120 g, beef 84 g, lamb 23 g. At the survey's 150 g
  //    portion that's the main-meal days below, with the rest of the week
  //    vegetarian. Eating out once a week and "some" food waste are
  //    assumptions.
  const UK_PROFILE = {
    electricityKwh: 2500, // Ofgem typical household, a year
    gasKwh: 9500,
    household: 2.4, // people per household (ONS)
    waterLitres: 140, // per person per day (CCW)
    flightsPerPerson: 80.9 / 69.3, // return flights a year (ONS)
    dogsPerPerson: 15.5 / 69.3, // UK Pet Food
    catsPerPerson: 13.1 / 69.3,
    commuteKm: 3.1, // one way, per weekday (DfT NTS)
    carsPerPerson: 34.353 / 69.3, // licensed cars (DfT, June 2025) per person
    driverMiles: 2758, // miles a year as a car or van driver, per person (DfT NTS 2025)
    chickenG: 230, // Defra Family Food, g per person per week
    porkG: 137,
    fishG: 120,
    beefG: 84,
    lambG: 23,
  };
  const UK_TYPICAL_SURVEY = {};
  // Rebuilt whenever the profile or the meat portion changes (Inputs page).
  function buildUkTypical(portionKg) {
    const p = UK_PROFILE;
    const g = portionKg * 1000;
    const meatG = p.chickenG + p.porkG + p.fishG + p.beefG + p.lambG;
    Object.assign(UK_TYPICAL_SURVEY, {
      meals: {
        diet: "meat_eater",
        eatOut: 1,
        foodWaste: "some",
        weekMix: { chicken: p.chickenG / g, pork: p.porkG / g, fish: p.fishG / g, beef: p.beefG / g, lamb: p.lambG / g, veggie: 7 - meatG / g },
      },
      commute: { distance: p.commuteKm, Mon: "car_petrol", Tue: "car_petrol", Wed: "car_petrol", Thu: "car_petrol", Fri: "train" },
      // A medium petrol car's making, shared out by the number of cars per person.
      car: { owns: "yes" },
      // Driving beyond the commute comes from the yearly miles, so nothing counts twice.
      cars: [{ fuel: "petrol", size: "medium", share: 1 / p.carsPerPerson, miles: p.driverMiles }],
      flights: [{ from: "LHR", to: "BCN", cabin: "economy", returnTrip: true, trips: p.flightsPerPerson }],
      energy: { electricityKwh: p.electricityKwh / 12, gasKwh: p.gasKwh / 12, greenTariff: false, household: p.household },
      water: { liters: p.waterLitres * 30.4 * p.household },
      pets: { dogs: p.dogsPerPerson * p.household, cats: p.catsPerPerson * p.household },
      banking: { amount: 0, bank: "", pensionPot: 0, pensionProvider: "" },
    });
  }
  // Shopping isn't in the survey yet, so results add a typical UK figure as
  // an assumption: household spending on clothing and footwear, household
  // goods (furniture, textiles, appliances, tableware, tools, upkeep),
  // electronics and phones, and hobbies and leisure (recreational durables,
  // services, books). Defra UK carbon footprint 2023 (published June 2026),
  // Summary_product, kt CO2e, divided by the ONS mid-2023 UK population of
  // 68.265m. About 1.0 t per person.
  const ASSUMED_SHOPPING = {
    clothesKg: ((10470.9967 + 1550.4092) / 68265) * 1000,
    householdKg: ((13374.895 + 5167.8897 + 7839.8949 + 3337.4428 + 1140.439 + 1628.0991) / 68265) * 1000,
    electronicsKg: ((7602.0874 + 1960.2707) / 68265) * 1000,
    hobbiesKg: ((4426.82 + 7503.65 + 2117.1873) / 68265) * 1000,
  };
  ASSUMED_SHOPPING.totalKg = ASSUMED_SHOPPING.clothesKg + ASSUMED_SHOPPING.householdKg + ASSUMED_SHOPPING.electronicsKg + ASSUMED_SHOPPING.hobbiesKg;

  // Shared footprint: each UK resident's share of emissions from public
  // services (central and local government: NHS, schools, councils,
  // defence) and from capital investment (infrastructure, buildings,
  // business equipment). Defra, UK carbon footprint 2023 (published June
  // 2026), Summary_final_demand, kt CO2e, divided by the ONS mid-2023 UK
  // population of 68.265m. The same for everyone; not part of the survey.
  const SHARED_FOOTPRINT = {
    publicServicesKg: ((53028.3 + 26235.1) / 68265) * 1000,
    infrastructureKg: (84258.5 / 68265) * 1000,
  };
  SHARED_FOOTPRINT.totalKg = SHARED_FOOTPRINT.publicServicesKg + SHARED_FOOTPRINT.infrastructureKg;

  // Categories used in the UK comparison (everything except banking).
  const UK_COMPARISON_KEYS = ["meals", "commute", "flights", "energy", "water", "pets"];
  const BUDGET_YEARLY = 2500; // 1.5°C budget, kg CO2e / year
  // DESNZ 2026 conversion factors (full set), kg CO2e per kWh. UK grid
  // electricity: generated 0.13096 + transmission & distribution losses
  // 0.01299 + well-to-tank for generation 0.03682 + well-to-tank for T&D
  // 0.00359 = 0.18436.
  const ELECTRICITY_FACTOR = 0.13096 + 0.01299 + 0.03682 + 0.00359;
  // Renewable tariff: the lifecycle emissions (making, building, running and
  // dismantling) of UK wind, solar and hydro, weighted by what each made in
  // 2025, plus network losses. GWh: DESNZ Energy Trends table 6.1 (Sept
  // 2026), electricity generated in 2025. kg CO2e per kWh: IPCC AR5 WGIII
  // Annex III lifecycle medians (solar is the midpoint of rooftop 0.041 and
  // utility-scale 0.048; wave and tidal, 0.01% of the mix, take offshore
  // wind's figure). Bioenergy (27% of UK renewable electricity) is left out:
  // most "100% renewable" tariffs are wind and solar backed, and its
  // lifecycle figure is uncertain (see How we calculate). Losses use the
  // DESNZ 2026 ratio of T&D to generation (0.01299 / 0.13096).
  const RENEWABLE_MIX_2025 = [
    // [GWh in 2025, lifecycle kg CO2e per kWh]
    [52020.69, 0.012], // offshore wind
    [34419.45, 0.011], // onshore wind
    [20124.56, (0.041 + 0.048) / 2], // solar photovoltaics
    [5386.02, 0.024], // hydro
    [15.98, 0.012], // shoreline wave and tidal
  ];
  const GREEN_ELECTRICITY_FACTOR =
    (RENEWABLE_MIX_2025.reduce((t, [gwh, f]) => t + gwh * f, 0) / RENEWABLE_MIX_2025.reduce((t, [gwh]) => t + gwh, 0)) * (1 + 0.01299 / 0.13096);
  // Natural gas, gross CV: burning 0.18231 + well-to-tank 0.03021 = 0.21252.
  const GAS_FACTOR = 0.18231 + 0.03021;
  // Water, kg per 1,000 litres (a cubic metre): supply 0.1913 + treatment
  // 0.17088 = 0.36218 (the same in 2025 and 2026).
  const WATER_FACTOR = 0.1913 + 0.17088;
  // Fun ways to picture a footprint. CO2 is a gas: a tonne fills about
  // 535 m³ (1.87 kg/m³ at 15 °C at sea level), so a footprint makes a cube we
  // can measure in heights. Weights are typical adults; heights are published.
  // Picture it's everyday comparisons (the fun ones below are for sharing).
  const EVERYDAY_COMPARISONS = {
    // A mature tree soaks up about 22 kg of CO2 a year.
    treeKgYear: 22,
    treeSource: "A mature tree absorbs about 22 kg (48 lb) of CO₂ a year (Arbor Day Foundation).",
    // One full smartphone charge uses about 0.019 kWh (US EPA); the app turns
    // it into CO2 with the UK grid factor (ELECTRICITY_FACTOR, DESNZ).
    phoneKwh: 0.019,
    phoneSource: "A full smartphone charge uses about 0.019 kWh (US EPA, Greenhouse Gas Equivalencies Calculator).",
    // Then your mascot (you can change it), this one until you pick.
    defaultMascot: "capybara",
  };
  const FUN_COMPARISONS = {
    co2Density: 1.87,
    // type "w": by weight (size in kg); "h": by height (size in m), measured
    // against your CO2 as a cube of gas. In the order the slideshow shows.
    items: [
      { key: "lettuce", short: "Lettuce", emoji: "🥬", one: "Liz Truss lettuce", many: "Liz Truss lettuces", type: "w", size: 0.5, dot: "#7FAE4E", source: "The Daily Star's iceberg lettuce, about 0.5 kg." },
      { key: "devito", short: "Danny DeVito", emoji: "🧍", one: "Danny DeVito", many: "Danny DeVitos", type: "h", size: 1.47, dot: "#4F5866", source: "Danny DeVito: 1.47 m." },
      { key: "kakapo", short: "Kākāpō", emoji: "🦜", one: "kākāpō", many: "kākāpō", type: "w", size: 2, dot: "#6F9136", source: "A typical adult kākāpō, the flightless New Zealand parrot: 2 kg." },
      { key: "lincoln", short: "Lincoln", emoji: "🎩", one: "Abraham Lincoln", many: "Abraham Lincolns", type: "h", size: 1.93, dot: "#2E2A22", source: "Abraham Lincoln: 1.93 m." },
      { key: "axolotl", short: "Axolotl", emoji: "🦎", one: "axolotl", many: "axolotls", type: "w", size: 0.1, dot: "#EC7F9B", source: "A typical adult axolotl: 100 g." },
      { key: "bus", short: "Bus", emoji: "🚌", one: "London double-decker bus", many: "double-decker buses", type: "h", size: 4.38, dot: "#C8352E", source: "A London double-decker bus: 4.38 m." },
      { key: "shoebill", short: "Shoebill", emoji: "🐦", one: "shoebill", many: "shoebills", type: "w", size: 5.6, dot: "#7F8C99", source: "A typical adult shoebill stork: 5.6 kg." },
      { key: "giraffe", short: "Giraffe", emoji: "🦒", one: "giraffe", many: "giraffes", type: "h", size: 5.5, dot: "#E0A33A", source: "An adult giraffe: about 5.5 m." },
      { key: "capybara", short: "Capybara", emoji: "🍊", one: "capybara (with orange)", many: "capybaras (with oranges)", type: "w", size: 50, dot: "#A0754E", source: "A typical adult capybara: 50 kg (orange not included)." },
      { key: "pangolin", short: "Pangolin", emoji: "🦔", one: "pangolin", many: "pangolins", type: "w", size: 7, dot: "#A6784B", source: "A typical adult Sunda pangolin: 7 kg." },
      { key: "sunfish", short: "Sunfish", emoji: "🐟", one: "ocean sunfish", many: "ocean sunfish", type: "w", size: 1000, dot: "#8E9CA6", source: "A typical adult ocean sunfish: 1,000 kg." },
      { key: "narwhal", short: "Narwhal", emoji: "🐋", one: "narwhal", many: "narwhals", type: "w", size: 1300, dot: "#7F909A", source: "A typical adult narwhal: 1,300 kg." },
      { key: "argentinosaurus", short: "Argentinosaurus", emoji: "🦕", one: "Argentinosaurus", many: "Argentinosauruses", type: "w", size: 70000, dot: "#7FA06B", source: "Argentinosaurus, one of the heaviest dinosaurs: an estimated 70 tonnes." },
    ],
    // Hand-drawn 48x48 pictures: [path, fill, stroke, stroke width] each,
    // shaded to look 3D by the clay filter in app.js.
    art: {"lettuce":[["M24 45c-10 0-18-6.6-18-15.6C6 19 14 9 24 9s18 10 18 20.4C42 38.4 34 45 24 45Z","#7FAE4E","#4E7A2E",1.4],["M7.6 25c2.2-1.6 3.8-.4 5.4-2.2s1.8-4.4 4.4-4.8 3.6 1.6 5.8.2 2.4-4 5-3.4 2.8 3.6 5.2 4 3.8-1 5.4.8 1.6 3.4 2.6 4.6","none","#4E7A2E",1.4],["M24 41.6c-7 0-12.2-4.8-12.2-11.4 0-7 5.4-13.4 12.2-13.4s12.2 6.4 12.2 13.4c0 6.6-5.2 11.4-12.2 11.4Z","#C7E08F","none",0],["M24 41.4V30M24 36c-3-1.4-5-3.2-5.8-5.6M24 38.4c3.2-1.6 5.2-3.6 6-6.2","none","#7FAE4E",1.3],["M14.8 25a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0 -8.4 0Z","#FFFFFF","#2E2A22",1.2],["M24.8 25a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0 -8.4 0Z","#FFFFFF","#2E2A22",1.2],["M18.4 26.2a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0 -3.6 0Z","#2E2A22","none",0],["M26.0 25.8a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0 -3.6 0Z","#2E2A22","none",0]],"devito":[["M15.8 44.6c0-1.2.9-2 2.1-2h4.8v2.6Z","#1E1F23","none",0],["M32.2 44.6c0-1.2-.9-2-2.1-2h-4.8v2.6Z","#1E1F23","none",0],["M18.2 35h5.2v8h-5.2ZM24.6 35h5.2v8h-5.2Z","#2F333B","none",0],["M12.4 27.2c0-5.8 5.2-9.6 11.6-9.6s11.6 3.8 11.6 9.6v9.4c0 .9-.7 1.6-1.6 1.6H14c-.9 0-1.6-.7-1.6-1.6Z","#4A505C","none",0],["M13.2 27.6c-1.8 2.4-2.8 5.6-3 8.8M34.8 27.6c1.8 2.4 2.8 5.6 3 8.8","none","#4A505C",4.4],["M8.2 37a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z","#EBB592","none",0],["M35.8 37a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z","#EBB592","none",0],["M20 18.2 24 25.8l4-7.6Z","#F4F1EA","none",0],["M23 20.6h2l.8 5.6-1.8 2.2-1.8-2.2Z","#8C2F2B","none",0],["M19.8 18.2l4.2 7.6-2.8-1.2-2.4 3.8-1.8-8.6ZM28.2 18.2 24 25.8l2.8-1.2 2.4 3.8 1.8-8.6Z","#3B414C","none",0],["M23.25 30.6a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0ZM23.25 33.6a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0Z","#25282E","none",0],["M21.4 15.6h5.2v3h-5.2Z","#D59A74","none",0],["M16.6 11.8c0 1.2.6 2.2 1.4 2.2l.4-4.2c-1-.2-1.8.8-1.8 2ZM31.4 11.8c0 1.2-.6 2.2-1.4 2.2l-.4-4.2c1-.2 1.8.8 1.8 2Z","#D59A74","none",0],["M17.2 10.6c0-4.6 3-7.6 6.8-7.6s6.8 3 6.8 7.6c0 4.6-3 7.6-6.8 7.6s-6.8-3-6.8-7.6Z","#EBB592","none",0],["M20.2 5.4c1.4-1 3-1.2 4.6-.8","none","#FFFFFF",1.4],["M17.4 12.6c-.8-2.6 0-5 1.6-6.2M30.6 12.6c.8-2.6 0-5-1.6-6.2","none","#3E2C22",2.4],["M18.2 14.8c-1-.6-1.4-1.6-1.4-2.6M29.8 14.8c1-.6 1.4-1.6 1.4-2.6","none","#3E2C22",1.6],["M19.8 8.8c1-.7 2.4-.7 3.2 0M25 8.8c.8-.7 2.2-.7 3.2 0","none","#3E2C22",1.1],["M20.55 10.8a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM25.75 10.8a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0Z","#2E2A22","none",0],["M24.2 11c-.8 1.4-1 2.6-.2 3.2.5.3 1.1.3 1.6 0","none","#B97A55",1],["M19.0 13.6a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM26.6 13.6a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z","rgba(214,120,100,.35)","none",0],["M21.4 15c1.6 1.3 3.6 1.3 5.2 0","none","#8C4A2A",1.1]],"kakapo":[["M20.4 40l-1 4.4M27.6 40l1 4.4M17.6 44.4h3.6M27.2 44.4h3.6","none","#9A8A7A",1.6],["M8.6 30.4c0-9 6.8-16 15.4-16s15.4 7 15.4 16c0 6.2-5.6 11-15.4 11S8.6 36.6 8.6 30.4Z","#7E9E3E","none",0],["M14 32.6c0-5 4.4-8 10-8s10 3 10 8c0 4-4.4 7-10 7s-10-3-10-7Z","#B3C566","none",0],["M28 21.8c3 1 5.2 3.2 6.2 6.2M30.2 19.8c3 1.4 5 3.8 6 6.6M11.8 26.4c1.4-2 3.4-3.4 5.6-4.2M14 28.6c1-1.2 2.4-2 4-2.4","none","#5E7A2C",1.2],["M16.6 15.8c2-3.8 4.6-5.4 7.4-5.4s5.4 1.6 7.4 5.4c-1.6 2.6-4.4 3.8-7.4 3.8s-5.8-1.2-7.4-3.8Z","#C9B86A","none",0],["M19.4 14.4a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0ZM25.8 14.4a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0Z","#2E2A22","none",0],["M24 15.2c-1.4 0-2.1 1-2.1 2.3 0 1.4.8 2.7 2.1 3.5 1.3-.8 2.1-2.1 2.1-3.5 0-1.3-.7-2.3-2.1-2.3Z","#ECE4CC","none",0],["M17.8 17.6l-4 .6M17.8 18.8l-3.6 1.8M30.2 17.6l4 .6M30.2 18.8l3.6 1.8","none","#ECE4CC",0.8]],"lincoln":[["M16.8 44.5a3.2 1.2 0 1 0 6.4 0a3.2 1.2 0 1 0 -6.4 0ZM24.8 44.5a3.2 1.2 0 1 0 6.4 0a3.2 1.2 0 1 0 -6.4 0Z","#1F1F1F","none",0],["M18.4 35h4.2v9.2h-4.2ZM25.4 35h4.2v9.2h-4.2Z","#2B2B30","none",0],["M16.2 26.6c-1.8 2.6-2.4 5.4-2.4 8.4M31.8 26.6c1.8 2.6 2.4 5.4 2.4 8.4","none","#26262B",3.8],["M15.4 26.2c0-3 3.6-4.9 8.6-4.9s8.6 1.9 8.6 4.9v11.2c0 .9-.7 1.6-1.6 1.6H17c-.9 0-1.6-.7-1.6-1.6Z","#26262B","none",0],["M12.1 35.8a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0ZM32.5 35.8a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0Z","#E9B48F","none",0],["M21 21.5 24 27.2l3-5.7Z","#F4F1EA","none",0],["M22 22.4l2 1.1 2-1.1v2.6l-2-1.1-2 1.1Z","#1F1F1F","none",0],["M17.4 16.2a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0ZM28.4 16.2a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z","#D9A07A","none",0],["M18.4 15.8a5.6 5.8 0 1 0 11.2 0a5.6 5.8 0 1 0 -11.2 0Z","#E9B48F","none",0],["M18.4 15.6c0 5.2 2.4 8.6 5.6 8.6s5.6-3.4 5.6-8.6c-.8 3.3-2.8 4.9-5.6 4.9s-4.8-1.6-5.6-4.9Z","#3A2A20","none",0],["M18.6 12.8c-.5 1.2-.5 2.6 0 3.8M29.4 12.8c.5 1.2.5 2.6 0 3.8","none","#3A2A20",1.6],["M20.2 15a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0Z","#FFFFFF","#2E2A22",0.45],["M21.11 15.2a0.84 0.84 0 1 0 1.68 0a0.84 0.84 0 1 0 -1.68 0Z","#2E2A22","none",0],["M22.07 14.75a0.3 0.3 0 1 0 0.6 0a0.3 0.3 0 1 0 -0.6 0Z","#FFFFFF","none",0],["M24.8 15a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0Z","#FFFFFF","#2E2A22",0.45],["M25.71 15.2a0.84 0.84 0 1 0 1.68 0a0.84 0.84 0 1 0 -1.68 0Z","#2E2A22","none",0],["M26.67 14.75a0.3 0.3 0 1 0 0.6 0a0.3 0.3 0 1 0 -0.6 0Z","#FFFFFF","none",0],["M20.2 12.9c1-.6 2.2-.6 3 0M24.8 12.9c.8-.6 2-.6 3 0","none","#3A2A20",1],["M24 15.6c-.5 1-.5 1.8.2 2.2","none","#C98A62",0.9],["M22.5 18.7c1 .7 2.1.7 3.1 0","none","#7A3E28",0.9],["M19.5 17.6a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM26.7 17.6a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","rgba(214,120,100,.34)","none",0],["M18 2.6c0-.7.5-1.2 1.2-1.2h9.6c.7 0 1.2.5 1.2 1.2V10H18Z","#1F1F1F","none",0],["M18 7.6h12V10H18Z","#6B4A34","none",0],["M14.4 9.9h19.2c.7 0 1.2.5 1.2 1.15s-.5 1.15-1.2 1.15H14.4c-.7 0-1.2-.5-1.2-1.15s.5-1.15 1.2-1.15Z","#1F1F1F","none",0]],"axolotl":[["M19 34.4l-1.4 5M27.6 34.6l1 4.8M21 24.8l-2.2-3.4M31 25l1.4-3.4","none","#EE97AB",2.2],["M9 30.2c0-3 3-5.2 8-5.2h14c4 0 7 1.6 9 4l5.4 1-5.4 2.2c-2 3-6 4.2-10 4.2H17c-5 0-8-2.2-8-6.2Z","#F4A7B9","none",0],["M35.6 29.8c2.4-2.2 5.6-3.2 9-2.2-2.4 2.4-5.6 3.4-9 2.2Z","#F7C3CF","none",0],["M5.6 26.8c0-4.4 3.6-7.2 8.2-7.2s8.2 2.8 8.2 7.2-3.6 7.2-8.2 7.2-8.2-2.8-8.2-7.2Z","#F7B8C6","none",0],["M7.6 21.4l-3.8-3.2M9.8 20.2l-1.8-4.4M12.6 19.8l.2-4.6M7.6 32.2l-3.8 3M9.8 33.4l-1.6 4.2","none","#E2577A",1.9],["M2.9 18.2a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM7.1 15.8a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM11.9 15.2a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM2.9 35.2a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM7.3 37.6a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","#E2577A","none",0],["M9.5 25.4a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0ZM15.9 25.4a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z","#2E2A22","none",0],["M11.2 29c1.6 1.1 3.6 1.1 5.2 0","none","#C2556B",1]],"bus":[["M9 6h30a4 4 0 0 1 4 4v30H5V10a4 4 0 0 1 4-4Z","#C8312B","none",0],["M8.4 10h8v7h-8ZM18.6 10h8v7h-8ZM28.8 10h10.6v7H28.8Z","#CFE4EE","none",0],["M5 20h38v2.2H5Z","#F2D7A4","none",0],["M8.4 25h7.6v6.4H8.4ZM18 25h7.6v6.4H18Z","#CFE4EE","none",0],["M30 24.6h9.4V40H30Z","#8E1F1A","none",0],["M30.6 19.4h8.2","none","#2E2A22",1.6],["M9.4 15l2.6-4M19.6 15l2.6-4M9.4 29.6l2.4-3.6","none","#FFFFFF",0.8],["M30 25h9.4v6H30Z","#CFE4EE","none",0],["M40.1 35.6a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z","#F7E3A1","none",0],["M9 41a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z","#2E2A22","none",0],["M31 41a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z","#2E2A22","none",0],["M11.5 41a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0Z","#B9B9B9","none",0],["M33.5 41a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0Z","#B9B9B9","none",0]],"shoebill":[["M22 30l-1.2 14.6M26.4 30l1.2 14.6M18.6 44.6h4M25.8 44.6h4","none","#4A4F5A",1.6],["M13.6 26.4c0-6.2 5-10.4 11.2-10.4 5 0 8.2 3 8.2 7.2v4c0 4.2-4.2 7.4-10.2 7.4-5.2 0-9.2-3.2-9.2-8.2Z","#8C99A6","none",0],["M15.6 24.6c4.2-3.2 10.4-3.2 14.6 0-3.2 4.2-11.4 4.2-14.6 0Z","#6E7B88","none",0],["M28.6 17.2c0-4 0-7-1-10","none","#8C99A6",4.4],["M22.8 8a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0 -8.4 0Z","#9AA7B3","none",0],["M30 6.2c4.2 0 8.8 1.4 11.4 4.2.6.8.2 1.8-.8 2l-10 1.4c-1.4.2-2.6-.8-2.6-2.2V8Z","#C9B17A","none",0],["M40.4 12.4l1.6 1.8-2-.2Z","#8C6E3A","none",0],["M23.4 4.8c-1-1.2-1.4-2.4-1.2-3.6","none","#9AA7B3",1.2],["M25.2 7.1a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0Z","#F2E4A0","#2E2A22",0.51],["M26.25 7.25a0.95 0.95 0 1 0 1.9 0a0.95 0.95 0 1 0 -1.9 0Z","#2E2A22","none",0],["M27.34 6.74a0.34 0.34 0 1 0 0.68 0a0.34 0.34 0 1 0 -0.68 0Z","#FFFFFF","none",0],["M24.8 5.1l3.6.9","none","#5E6B78",1.1]],"giraffe":[["M13.6 27c-1.7 1.6-2.5 3.6-2.7 5.8","none","#D9A441",1.4],["M9.65 33.6a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0 -2.3 0Z","#7A5A2A","none",0],["M16.6 33v10.4M21.4 33.6v9.8M29.6 33.6v9.8M34.4 33v10.4","none","#DFAD44",3.2],["M15 43.2h3.2V45H15ZM19.8 43.2H23V45h-3.2ZM28 43.2h3.2V45H28ZM32.8 43.2H36V45h-3.2Z","#7A5A2A","none",0],["M12.8 29.2a12.4 6.8 0 1 0 24.8 0a12.4 6.8 0 1 0 -24.8 0Z","#E8B84A","none",0],["M32.8 26.6C33.8 20.4 34.8 14.4 36.2 9.6","none","#E8B84A",5.4],["M34.2 5.6c-1.6-1-3-.9-3.9.2 1.1 1 2.6 1 3.9-.2Z","#D9A441","none",0],["M33.6 7.6c0-2.4 2-4 4.4-4 1.6 0 2.9.6 3.8 1.6l2.7 1.2c1 .5 1.4 1.5 1 2.5-.4.9-1.3 1.4-2.3 1.2l-4.6.9c-2.8.3-5-1-5-3.4Z","#E8B84A","none",0],["M41.4 8.5a2 1.6 0 1 0 4 0a2 1.6 0 1 0 -4 0Z","#F3D38A","none",0],["M36.6 4.2V2M39.2 4V2","none","#C99A3A",1.3],["M35.65 1.75a0.95 0.95 0 1 0 1.9 0a0.95 0.95 0 1 0 -1.9 0ZM38.25 1.75a0.95 0.95 0 1 0 1.9 0a0.95 0.95 0 1 0 -1.9 0Z","#7A5A2A","none",0],["M15.7 28.2a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0ZM21.3 31.6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0ZM24.9 26.4a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0ZM30.1 30.8a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0ZM20.3 25.2a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM32.5 21.2a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM33.6 16.2a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0ZM34.6 12a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","#B8762E","none",0],["M37.4 6.5a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0Z","#FFFFFF","#2E2A22",0.45],["M38.27 6.7a0.78 0.78 0 1 0 1.56 0a0.78 0.78 0 1 0 -1.56 0Z","#2E2A22","none",0],["M39.16 6.28a0.28 0.28 0 1 0 0.56 0a0.28 0.28 0 1 0 -0.56 0Z","#FFFFFF","none",0],["M44.08 8a0.32 0.32 0 1 0 0.64 0a0.32 0.32 0 1 0 -0.64 0Z","#7A5A2A","none",0],["M41.9 10.1c.9.4 1.8.2 2.4-.4","none","#7A5A2A",0.7],["M39.9 9a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","rgba(214,120,100,.34)","none",0]],"capybara":[["M15.6 37v6.2M21 38v5.2M30.6 38v5.2M36 37v6.2","none","#86603F",3.8],["M8.6 29.6c0-6.6 6.4-11 15.6-11h7.4c6.4 0 10 4.4 10 9.8v2.4c0 4.6-3.4 7.8-8.6 7.8H17.4c-5.4 0-8.8-3.4-8.8-9Z","#A67A52","none",0],["M29.6 11.8a1.8 1.6 0 1 0 3.6 0a1.8 1.6 0 1 0 -3.6 0Z","#86603F","none",0],["M30.6 12a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0Z","#6E4C30","none",0],["M28.6 17.2c0-3.6 2.8-6 6.6-6h3.4c3.4 0 6 2.6 6 6v5c0 2.6-2 4.6-4.6 4.6h-6c-3 0-5.4-2.2-5.4-5.2Z","#B08258","none",0],["M39.4 17.4H43c1 0 1.7.8 1.7 1.8v3c0 2.4-1.6 4.2-4 4.4h-1.3Z","#94694A","none",0],["M42.05 18.7a1.05 0.75 0 1 0 2.1 0a1.05 0.75 0 1 0 -2.1 0Z","#4A3424","none",0],["M34.85 16.2a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0 -3.5 0Z","#FFFFFF","#2E2A22",0.53],["M35.92 16.4a0.98 0.98 0 1 0 1.96 0a0.98 0.98 0 1 0 -1.96 0Z","#2E2A22","none",0],["M37.04 15.87a0.35 0.35 0 1 0 0.7 0a0.35 0.35 0 1 0 -0.7 0Z","#FFFFFF","none",0],["M40.3 23c1 .8 2.4.8 3.3-.2","none","#5E4028",0.9],["M36.8 21.4a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z","rgba(214,120,100,.34)","none",0],["M33.2 7.8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0Z","#F29A2E","none",0],["M34.5 6.7c.5-.9 1.3-1.5 2.2-1.6","none","#FFD08A",0.8],["M36.8 4.8c.8-1.5 2.2-2 3.5-1.3-.8 1.3-2.1 1.8-3.5 1.3Z","#5C8A3A","none",0]],"pangolin":[["M15 36v7.2M21 37v6.2M30 37v6.2M36 36v7.2","none","#7A5A3A",3.2],["M35.6 26.6c4.6.6 8.4 3.6 10.8 9-3.8.6-7.8.2-11.2-1.4Z","#A6784B","none",0],["M9 34c0-9.6 7-17 16.6-17 8.6 0 14.6 6 14.6 13.6 0 5-3.6 8.4-9 8.4H14.4c-3.2 0-5.4-2-5.4-5Z","#B4844F","none",0],["M18.4 21.4c1.4 1.7 3.6 1.7 5 0M23.4 21.4c1.4 1.7 3.6 1.7 5 0M28.4 21.4c1.4 1.7 3.6 1.7 5 0M14.4 25.8c1.4 1.7 3.6 1.7 5 0M19.4 25.8c1.4 1.7 3.6 1.7 5 0M24.4 25.8c1.4 1.7 3.6 1.7 5 0M29.4 25.8c1.4 1.7 3.6 1.7 5 0M34.4 25.8c1.3 1.6 3.2 1.7 4.6.3M16.9 30.2c1.4 1.7 3.6 1.7 5 0M21.9 30.2c1.4 1.7 3.6 1.7 5 0M26.9 30.2c1.4 1.7 3.6 1.7 5 0M31.9 30.2c1.4 1.7 3.6 1.7 5 0M36.9 30.2c1 1.2 2.2 1.5 3.3.9M19.4 34.6c1.4 1.7 3.6 1.7 5 0M24.4 34.6c1.4 1.7 3.6 1.7 5 0M29.4 34.6c1.4 1.7 3.6 1.7 5 0M37.6 31.6c2.2.3 4.2 1.2 5.8 2.8","none","#8A6238",1.15],["M12.2 30.6a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z","#A6784B","none",0],["M2 35.8c1.6-3.4 4.6-5.6 8.2-5.6 2.6 0 4.4 1.6 4.4 3.9 0 2.7-2.6 4.6-5.8 4.6-2 0-3.8-.6-4.8-1.8Z","#D2AE86","none",0],["M2.05 35.7a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0Z","#4A3424","none",0],["M8.75 33.2a1.55 1.55 0 1 0 3.1 0a1.55 1.55 0 1 0 -3.1 0Z","#FFFFFF","#2E2A22",0.46],["M9.13 33.4a0.87 0.87 0 1 0 1.74 0a0.87 0.87 0 1 0 -1.74 0Z","#2E2A22","none",0],["M10.12 32.94a0.31 0.31 0 1 0 0.62 0a0.31 0.31 0 1 0 -0.62 0Z","#FFFFFF","none",0],["M5.6 37.2c1 .6 2.2.5 3-.2","none","#7A5636",0.8],["M7.3 35.8a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","rgba(214,120,100,.34)","none",0]],"sunfish":[["M28 10 31 1.4l3.2 10ZM28 38 31 46.6l3.2-10Z","#7E8C96","none",0],["M7.6 24c0-9 7.2-15.2 16.4-15.2 6.2 0 10.2 2 13.2 5.2l1 9.8-1 10c-3 3.2-7 5.2-13.2 5.2-9.2 0-16.4-6-16.4-15Z","#A9B6BE","none",0],["M36.8 14c2.2 2 3.2 6 3.2 10s-1 8-3.2 10c1.4-1 3.2-1 4.2 0V14c-1 1-2.8 1-4.2 0Z","#8E9CA6","none",0],["M10 28c3 4.6 8 7.4 14 7.4 5 0 9-1.6 12-4.4-3 4.4-7.4 6.4-12 6.4-6 0-11-3.4-14-9.4Z","#D3DCE1","none",0],["M17.8 24c2.2-1 3.2-.4 3.2 1s-1 2-3.2 1Z","#8E9CA6","none",0],["M21.3 15.6a0.7 0.7 0 1 0 1.4 0a0.7 0.7 0 1 0 -1.4 0ZM25.8 19a0.6 0.6 0 1 0 1.2 0a0.6 0.6 0 1 0 -1.2 0ZM19.8 30.6a0.6 0.6 0 1 0 1.2 0a0.6 0.6 0 1 0 -1.2 0ZM28.3 26.2a0.7 0.7 0 1 0 1.4 0a0.7 0.7 0 1 0 -1.4 0Z","#8E9CA6","none",0],["M11.1 20.6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z","#FFFFFF","#2E2A22",0.75],["M11.8 20.9a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0Z","#2E2A22","none",0],["M13.4 20.15a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z","#FFFFFF","none",0],["M7.7 25.8c.9.9 2.3.9 3.2 0","none","#5E6B74",1]],"narwhal":[["M8.2 21.6 2.4 9.8","none","#F3EAD3",2.1],["M6.8 19.3l1.5-.9M5.5 16.5l1.4-.8M4.2 13.7l1.3-.7","none","#CDBF9E",0.7],["M38.6 27.4c2.4-1 4.6-3 6.2-5.6.8 2.6.6 5-.4 6.8 1.2 1.6 1.6 4 1 6.6-2-2.2-4.4-3.8-6.8-4.4Z","#7E909B","none",0],["M5 28.6c0-5.6 5.6-9.4 13.4-9.4H28c6 0 10.6 2.6 12.6 7 .5 1.2.5 2.4 0 3.6-2 3.8-6.6 6-12.6 6h-9.6C10.6 35.8 5 33.6 5 28.6Z","#94A6B1","none",0],["M6.4 30.6c2.4 2.8 6.8 3.8 12 3.8H28c5 0 8.8-1.2 11.4-3.6-2.2 3.4-6.4 5-11.4 5h-9.6c-6 0-10-1.6-12-5.2Z","#E4EBEF","none",0],["M19.6 32.4c-.6 2.4-2 4.2-4 5.2 2.8.4 5.4-.6 7.2-2.8Z","#7E909B","none",0],["M21.1 23a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM26.3 22.4a0.7 0.7 0 1 0 1.4 0a0.7 0.7 0 1 0 -1.4 0ZM30.7 24a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0ZM34.3 26.4a0.7 0.7 0 1 0 1.4 0a0.7 0.7 0 1 0 -1.4 0ZM25.4 26a0.6 0.6 0 1 0 1.2 0a0.6 0.6 0 1 0 -1.2 0Z","#74868F","none",0],["M9.75 26.4a2.05 2.05 0 1 0 4.1 0a2.05 2.05 0 1 0 -4.1 0Z","#FFFFFF","#2E2A22",0.61],["M10.3 26.65a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0 -2.3 0Z","#2E2A22","none",0],["M11.61 26.04a0.41 0.41 0 1 0 0.82 0a0.41 0.41 0 1 0 -0.82 0Z","#FFFFFF","none",0],["M6.6 30.4c1.4 1.2 3.4 1.4 5 .6","none","#5E707A",0.9],["M13.6 29.8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z","rgba(214,120,100,.34)","none",0]],"argentinosaurus":[["M39 27c3.4-.2 6.4 1.4 8 4.6","none","#7FA06B",3.6],["M17.8 33v10.2M23.6 34v9.2M32.4 34v9.2M38.2 33v10.2","none","#6E8B5E",4.4],["M15.9 44.5h3.8M21.7 44.5h3.8M30.5 44.5h3.8M36.3 44.5h3.8","none","#58744B",1.2],["M13.4 29a14.6 8 0 1 0 29.2 0a14.6 8 0 1 0 -29.2 0Z","#7FA06B","none",0],["M17 25.6C13.4 20.2 10.6 13.8 9.4 7.8","none","#7FA06B",5],["M3.4 6.6c0-2.2 2.2-3.8 5-3.8 2.6 0 4.6 1.6 4.6 3.8 0 2.4-2 4-4.8 4s-4.8-1.6-4.8-4Z","#86A872","none",0],["M15.6 32.8c3.6 2.4 8 3.4 12.6 3.4s9-1 12.4-3.4","none","#A9C795",1.6],["M22.7 24.6a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM28.5 23a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0ZM33.7 25a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM19 27.4a1 1 0 1 0 2 0a1 1 0 1 0 -2 0ZM31.1 27.6a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","#6A8A57","none",0],["M7.2 5.8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0Z","#FFFFFF","#2E2A22",0.45],["M7.56 6a0.84 0.84 0 1 0 1.68 0a0.84 0.84 0 1 0 -1.68 0Z","#2E2A22","none",0],["M8.52 5.55a0.3 0.3 0 1 0 0.6 0a0.3 0.3 0 1 0 -0.6 0Z","#FFFFFF","none",0],["M4.3 5.7a0.3 0.3 0 1 0 0.6 0a0.3 0.3 0 1 0 -0.6 0Z","#58744B","none",0],["M4.5 8c1 .8 2.4.9 3.6.3","none","#58744B",0.8],["M9.1 8a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0Z","rgba(214,120,100,.34)","none",0]]},
    // The giant's body outline, for its "years of you" stripes.
    body: {"argentinosaurus":"M11.6 30c0-6.4 7.2-10.4 17.4-10.4S45 23.6 45 30c0 3.2-3 5.2-6.2 5.2H17.8c-4 0-6.2-2-6.2-5.2Z"},
  };

  const DOG_YEARLY = 770;
  const CAT_YEARLY = 310;
  // A horse or pony: feed, bedding and stabling, before any travel.
  // Wageningen University sport-horse model (2025): about 4.1 t a year.
  const HORSE_YEARLY = 4100;
  // Rabbits, guinea pigs, birds, fish and the like. No published study yet,
  // so a rough figure for food and bedding.
  const SMALL_PET_YEARLY = 45;
  const EAT_OUT_MULTIPLIER = 1.78;
  const PORTION = 0.15; // kg of meat in a main meal
  buildUkTypical(PORTION);
  // Meat, kg CO2e per kg of product: Poore & Nemecek (2018), Science
  // 360:987, global means (via Our World in Data): beef herd, lamb & mutton,
  // pig meat, poultry meat. The same dataset underlies Scarborough et al.
  // (2023), Nature Food, on UK diets.
  const MEAT_PER_KG = {
    chicken: 9.87,
    pork: 12.31,
    beef: 99.48,
    lamb: 39.72,
  };
  // Every day in the survey is a whole day of food. Vegan, vegetarian and
  // fish days are measured daily footprints (Choręziak & Rzymski 2025,
  // Nutrients 17:1377). A meat day is the vegetarian day plus a 150 g
  // portion of that meat.
  const VEGGIE_DAY = 2.45;
  const meatDay = (key) => Math.round((VEGGIE_DAY + PORTION * MEAT_PER_KG[key]) * 100) / 100;

  const DIETS = [
  {
    "key": "vegan",
    "label": "Vegan",
    "emoji": "🥗",
    "desc": "Plant-based only",
    "mealKey": "vegan"
  },
  {
    "key": "veggie",
    "label": "Vegetarian",
    "emoji": "🧀",
    "desc": "No meat or fish",
    "mealKey": "veggie"
  },
  {
    "key": "pescatarian",
    "label": "Pescatarian",
    "emoji": "🐟",
    "desc": "Fish, no meat",
    "mealKey": "fish"
  },
  {
    "key": "meat_eater",
    "label": "Meat eater",
    "emoji": "🥩",
    "desc": "A mix through the week",
    "mealKey": null
  }
];
  const MEAL_OPTIONS = [
  {
    "key": "vegan",
    "label": "Vegan",
    "emoji": "🥗",
    "factor": 1.38, // Choręziak & Rzymski 2025, vegan group's mean day
    "color": "#10b981"
  },
  {
    "key": "veggie",
    "label": "Vegetarian",
    "emoji": "🧀",
    "factor": VEGGIE_DAY,
    "color": "#84cc16"
  },
  {
    // A whole fish-eater day, like the vegan and vegetarian days above:
    // 2.72 kg CO2e per day (Choręziak & Rzymski 2025, Nutrients 17:1377).
    // It isn't a per-kg figure, so it isn't multiplied by a portion.
    "key": "fish",
    "label": "Fish",
    "emoji": "🐟",
    "factor": 2.72,
    "color": "#06b6d4"
  },
  {
    "key": "chicken",
    "label": "Chicken",
    "emoji": "🍗",
    "factor": meatDay("chicken"),
    "color": "#f59e0b"
  },
  {
    "key": "pork",
    "label": "Pork",
    "emoji": "🥓",
    "factor": meatDay("pork"),
    "color": "#f97316"
  },
  {
    "key": "beef",
    "label": "Beef",
    "emoji": "🥩",
    "factor": meatDay("beef"),
    "color": "#ef4444"
  },
  {
    "key": "lamb",
    "label": "Lamb",
    "emoji": "🍖",
    "factor": meatDay("lamb"),
    "color": "#b91c1c"
  }
];
  const EAT_OUT_OPTIONS = [
    { value: 0, label: "Never" },
    { value: 0.25, label: "1× a month" }, // once a month counts as a quarter of a week's 1×
    { value: 0.5, label: "2× a month" },
    { value: 1, label: "1× a week" },
    { value: 2, label: "2× a week" },
    { value: 3, label: "3× a week" },
    { value: 4, label: "4× a week" },
    { value: 5, label: "5× a week" },
    { value: 6, label: "6× a week" },
    { value: 7, label: "Every day" },
  ];
  // Plain words for how much is thrown away; the share stays as small print.
  const FOOD_WASTE = [
    { key: "low", label: "Hardly any (under 3%)", title: "Hardly any", range: "under 3%", emoji: "🟢", multiplier: 1.02 },
    { key: "some", label: "A little (3–10%)", title: "A little", range: "3–10%", emoji: "🟡", multiplier: 1.065 },
    { key: "high", label: "A fair amount (10–25%)", title: "A fair amount", range: "10–25%", emoji: "🟠", multiplier: 1.175 },
    { key: "severe", label: "A lot (over 25%)", title: "A lot", range: "over 25%", emoji: "🔴", multiplier: 1.4 },
  ];
  const COMMUTE_MODES = [
  {
    "key": "wfh",
    "label": "Work from home",
    "emoji": "🏠",
    "factor": 0
  },
  {
    "key": "walk_bike",
    "label": "Walk / Bike",
    "emoji": "🚲",
    "factor": 0
  },
  {
    "key": "train",
    "label": "Train",
    "emoji": "🚆",
    "factor": 0.03989
  },
  {
    // DESNZ 2026 London Underground: 0.01549 + 0.00728 (well-to-tank)
    // kg CO2e per passenger km. National rail above is 0.03092 + 0.00897.
    "key": "tube",
    "label": "Tube",
    "emoji": "🚇",
    "factor": 0.02277
  },
  {
    "key": "bus",
    "label": "Bus",
    "emoji": "🚌",
    "factor": 0.128
  },
  {
    "key": "ev",
    // DESNZ 2026 battery electric average car: 0.02951 (electricity
    // incl. T&D) + 0.01049 (well-to-tank) kg CO2e/km.
    "label": "Electric car",
    "emoji": "⚡",
    "factor": 0.04
  },
  {
    "key": "car_petrol",
    "label": "Car (petrol)",
    "emoji": "🚗",
    "factor": 0.20751
  },
  {
    "key": "car_diesel",
    "label": "Car (diesel)",
    "emoji": "🚙",
    "factor": 0.21411
  },
  {
    "key": "motorcycle",
    "label": "Motorcycle",
    "emoji": "🏍️",
    "factor": 0.118
  }
];
  // Cars someone owns or leases. "drive" is kg CO2e per km: DESNZ 2026
  // "Cars (by market segment)", the same segments ICCT uses for making the
  // car: small = Supermini, medium = Lower medium, large or SUV = Dual
  // purpose 4X4. Petrol and diesel: tailpipe ('Passenger vehicles') plus
  // well-to-tank ('WTT- pass vehs & travel- land'). Plug-in hybrids: their
  // petrol, plus UK electricity for EVs, its T&D, plus well-to-tank. Electric:
  // UK electricity for EVs, its T&D, plus well-to-tank. DESNZ publishes no
  // market-segment figures for full hybrids, so they use "Cars (by size)".
  // "make" is kg CO2e to make the car by size, from ICCT
  // (Bieker 2021, EU and UK cars): glider and powertrain at 5.2 t per tonne
  // of car for petrol and diesel, 5.7 t for plug-in hybrids and 4.7 t for
  // electric, times the average weight of small (1,155 kg), lower-medium
  // (1,382 kg) and SUV (1,537 kg) cars, plus the battery at 60 kg per kWh.
  // A full hybrid's 1.5 kWh battery adds about 0.1 t to the petrol figure.
  const CAR_TYPES = [
    { key: "petrol", label: "Petrol", drive_small: 0.14217 + 0.04019, drive_medium: 0.1601 + 0.04582, drive_large: 0.19109 + 0.0549, make_small: 6000, make_medium: 7200, make_large: 8000 },
    { key: "diesel", label: "Diesel", drive_small: 0.13461 + 0.03208, drive_medium: 0.14457 + 0.03482, drive_large: 0.19794 + 0.0483, make_small: 6000, make_medium: 7200, make_large: 8000 },
    { key: "hybrid", label: "Hybrid", drive_small: 0.1138 + 0.03026, drive_medium: 0.11678 + 0.02998, drive_large: 0.15846 + 0.03961, make_small: 6100, make_medium: 7300, make_large: 8100 },
    { key: "phev", label: "Plug-in hybrid", drive_small: 0.03002 + 0.01791 + 0.00178 + 0.0152, drive_medium: 0.07069 + 0.00668 + 0.00066 + 0.0242, drive_large: 0.09975 + 0.00977 + 0.00097 + 0.03308, make_small: 7200, make_medium: 8500, make_large: 9600 },
    { key: "ev", label: "Electric", drive_small: 0.02522 + 0.00249 + 0.00971, drive_medium: 0.02528 + 0.00251 + 0.0102, drive_large: 0.0281 + 0.00279 + 0.01106, make_small: 8100, make_medium: 9200, make_large: 11400 },
  ];
  const CAR_SIZES = [
    { key: "small", label: "Small", hint: "like a Corsa or Fiesta" },
    { key: "medium", label: "Medium", hint: "like a Golf or Focus" },
    { key: "large", label: "Large or SUV", hint: "like a Qashqai or 5 Series" },
  ];
  const KM_PER_MILE = 1.609344;

  // Modes for travel outside the daily commute (extra weekly travel and
  // long journeys): the motorised commute modes plus coach and
  // international rail. DESNZ 2026, kg CO2e per passenger km, including
  // well-to-tank.
  const TRAVEL_MODES = COMMUTE_MODES.filter((m) => m.factor > 0).concat([
    { key: "coach", label: "Coach", emoji: "🚌", factor: 0.03948 + 0.00656 },
    { key: "intl_rail", label: "International train", emoji: "🚆", factor: 0.01135 + 0.00117 },
  ]);

  // Flight factors: DESNZ 2026 conversion factors (unchanged from 2025), kg CO2e per passenger km,
  // with radiative forcing, plus well-to-tank (fuel production). Short-haul
  // has no premium or first class in DESNZ, so those use economy and
  // business. Domestic UK flights use DESNZ's average passenger figure.
  const CABINS = [
    { key: "economy", label: "Economy", emoji: "💺", short: 0.12576 + 0.02249, long: 0.11704 + 0.02461 },
    { key: "premium", label: "Premium economy", emoji: "🥂", short: 0.12576 + 0.02249, long: 0.18726 + 0.03937 },
    { key: "business", label: "Business", emoji: "🛋️", short: 0.18863 + 0.03373, long: 0.3394 + 0.07137 },
    { key: "first", label: "First class", emoji: "👑", short: 0.18863 + 0.03373, long: 0.46814 + 0.09844 },
  ];
  const FLIGHT_DOMESTIC_FACTOR = 0.22928 + 0.0335;
  // DESNZ: short-haul is up to 3,700 km; distances get an 8% uplift for
  // indirect routing and holding.
  const FLIGHT_LONG_HAUL_KM = 3700;
  const FLIGHT_DISTANCE_UPLIFT = 1.08;
  const AIRPORTS = [
  {
    "code": "LHR",
    "city": "London Heathrow",
    "country": "UK",
    "lat": 51.47,
    "lon": -0.4543
  },
  {
    "code": "LGW",
    "city": "London Gatwick",
    "country": "UK",
    "lat": 51.1481,
    "lon": -0.1903
  },
  {
    "code": "MAN",
    "city": "Manchester",
    "country": "UK",
    "lat": 53.3537,
    "lon": -2.275
  },
  {
    "code": "EDI",
    "city": "Edinburgh",
    "country": "UK",
    "lat": 55.95,
    "lon": -3.3725
  },
  {
    "code": "DUB",
    "city": "Dublin",
    "country": "Ireland",
    "lat": 53.4213,
    "lon": -6.2701
  },
  {
    "code": "CDG",
    "city": "Paris CDG",
    "country": "France",
    "lat": 49.0097,
    "lon": 2.5479
  },
  {
    "code": "AMS",
    "city": "Amsterdam",
    "country": "Netherlands",
    "lat": 52.3105,
    "lon": 4.7683
  },
  {
    "code": "FRA",
    "city": "Frankfurt",
    "country": "Germany",
    "lat": 50.0379,
    "lon": 8.5622
  },
  {
    "code": "MUC",
    "city": "Munich",
    "country": "Germany",
    "lat": 48.3538,
    "lon": 11.7861
  },
  {
    "code": "BCN",
    "city": "Barcelona",
    "country": "Spain",
    "lat": 41.2974,
    "lon": 2.0833
  },
  {
    "code": "MAD",
    "city": "Madrid",
    "country": "Spain",
    "lat": 40.4983,
    "lon": -3.5676
  },
  {
    "code": "LIS",
    "city": "Lisbon",
    "country": "Portugal",
    "lat": 38.7742,
    "lon": -9.1342
  },
  {
    "code": "FCO",
    "city": "Rome",
    "country": "Italy",
    "lat": 41.8003,
    "lon": 12.2389
  },
  {
    "code": "MXP",
    "city": "Milan",
    "country": "Italy",
    "lat": 45.6306,
    "lon": 8.7281
  },
  {
    "code": "ZRH",
    "city": "Zurich",
    "country": "Switzerland",
    "lat": 47.4647,
    "lon": 8.5492
  },
  {
    "code": "VIE",
    "city": "Vienna",
    "country": "Austria",
    "lat": 48.1103,
    "lon": 16.5697
  },
  {
    "code": "CPH",
    "city": "Copenhagen",
    "country": "Denmark",
    "lat": 55.6181,
    "lon": 12.6561
  },
  {
    "code": "ARN",
    "city": "Stockholm",
    "country": "Sweden",
    "lat": 59.6519,
    "lon": 17.9186
  },
  {
    "code": "OSL",
    "city": "Oslo",
    "country": "Norway",
    "lat": 60.1939,
    "lon": 11.1004
  },
  {
    "code": "HEL",
    "city": "Helsinki",
    "country": "Finland",
    "lat": 60.3172,
    "lon": 24.9633
  },
  {
    "code": "WAW",
    "city": "Warsaw",
    "country": "Poland",
    "lat": 52.1657,
    "lon": 20.9671
  },
  {
    "code": "ATH",
    "city": "Athens",
    "country": "Greece",
    "lat": 37.9364,
    "lon": 23.9445
  },
  {
    "code": "IST",
    "city": "Istanbul",
    "country": "Turkey",
    "lat": 41.2753,
    "lon": 28.7519
  },
  {
    "code": "JFK",
    "city": "New York JFK",
    "country": "USA",
    "lat": 40.6413,
    "lon": -73.7781
  },
  {
    "code": "LAX",
    "city": "Los Angeles",
    "country": "USA",
    "lat": 33.9416,
    "lon": -118.4085
  },
  {
    "code": "SFO",
    "city": "San Francisco",
    "country": "USA",
    "lat": 37.6213,
    "lon": -122.379
  },
  {
    "code": "ORD",
    "city": "Chicago",
    "country": "USA",
    "lat": 41.9742,
    "lon": -87.9073
  },
  {
    "code": "MIA",
    "city": "Miami",
    "country": "USA",
    "lat": 25.7959,
    "lon": -80.2871
  },
  {
    "code": "BOS",
    "city": "Boston",
    "country": "USA",
    "lat": 42.3656,
    "lon": -71.0096
  },
  {
    "code": "SEA",
    "city": "Seattle",
    "country": "USA",
    "lat": 47.4502,
    "lon": -122.3088
  },
  {
    "code": "IAD",
    "city": "Washington",
    "country": "USA",
    "lat": 38.9531,
    "lon": -77.4565
  },
  {
    "code": "ATL",
    "city": "Atlanta",
    "country": "USA",
    "lat": 33.6407,
    "lon": -84.4277
  },
  {
    "code": "DFW",
    "city": "Dallas",
    "country": "USA",
    "lat": 32.8998,
    "lon": -97.0403
  },
  {
    "code": "YYZ",
    "city": "Toronto",
    "country": "Canada",
    "lat": 43.6777,
    "lon": -79.6248
  },
  {
    "code": "YVR",
    "city": "Vancouver",
    "country": "Canada",
    "lat": 49.1939,
    "lon": -123.1844
  },
  {
    "code": "MEX",
    "city": "Mexico City",
    "country": "Mexico",
    "lat": 19.4361,
    "lon": -99.0719
  },
  {
    "code": "DXB",
    "city": "Dubai",
    "country": "UAE",
    "lat": 25.2532,
    "lon": 55.3657
  },
  {
    "code": "DOH",
    "city": "Doha",
    "country": "Qatar",
    "lat": 25.2731,
    "lon": 51.608
  },
  {
    "code": "DEL",
    "city": "Delhi",
    "country": "India",
    "lat": 28.5562,
    "lon": 77.1
  },
  {
    "code": "BOM",
    "city": "Mumbai",
    "country": "India",
    "lat": 19.0896,
    "lon": 72.8656
  },
  {
    "code": "SIN",
    "city": "Singapore",
    "country": "Singapore",
    "lat": 1.3644,
    "lon": 103.9915
  },
  {
    "code": "BKK",
    "city": "Bangkok",
    "country": "Thailand",
    "lat": 13.69,
    "lon": 100.7501
  },
  {
    "code": "HKG",
    "city": "Hong Kong",
    "country": "Hong Kong",
    "lat": 22.308,
    "lon": 113.9185
  },
  {
    "code": "PEK",
    "city": "Beijing",
    "country": "China",
    "lat": 40.0799,
    "lon": 116.6031
  },
  {
    "code": "PVG",
    "city": "Shanghai",
    "country": "China",
    "lat": 31.1443,
    "lon": 121.8083
  },
  {
    "code": "ICN",
    "city": "Seoul",
    "country": "South Korea",
    "lat": 37.4602,
    "lon": 126.4407
  },
  {
    "code": "NRT",
    "city": "Tokyo",
    "country": "Japan",
    "lat": 35.772,
    "lon": 140.3929
  },
  {
    "code": "KIX",
    "city": "Osaka",
    "country": "Japan",
    "lat": 34.4347,
    "lon": 135.2329
  },
  {
    "code": "KUL",
    "city": "Kuala Lumpur",
    "country": "Malaysia",
    "lat": 2.7456,
    "lon": 101.7099
  },
  {
    "code": "CGK",
    "city": "Jakarta",
    "country": "Indonesia",
    "lat": -6.1256,
    "lon": 106.6558
  },
  {
    "code": "MNL",
    "city": "Manila",
    "country": "Philippines",
    "lat": 14.5086,
    "lon": 121.0194
  },
  {
    "code": "SYD",
    "city": "Sydney",
    "country": "Australia",
    "lat": -33.9399,
    "lon": 151.1753
  },
  {
    "code": "MEL",
    "city": "Melbourne",
    "country": "Australia",
    "lat": -37.669,
    "lon": 144.841
  },
  {
    "code": "AKL",
    "city": "Auckland",
    "country": "New Zealand",
    "lat": -37.0082,
    "lon": 174.785
  },
  {
    "code": "JNB",
    "city": "Johannesburg",
    "country": "South Africa",
    "lat": -26.1392,
    "lon": 28.246
  },
  {
    "code": "CAI",
    "city": "Cairo",
    "country": "Egypt",
    "lat": 30.1219,
    "lon": 31.4056
  },
  {
    "code": "NBO",
    "city": "Nairobi",
    "country": "Kenya",
    "lat": -1.3192,
    "lon": 36.9278
  },
  {
    "code": "LOS",
    "city": "Lagos",
    "country": "Nigeria",
    "lat": 6.5774,
    "lon": 3.3211
  },
  {
    "code": "GRU",
    "city": "São Paulo",
    "country": "Brazil",
    "lat": -23.4356,
    "lon": -46.4731
  },
  {
    "code": "EZE",
    "city": "Buenos Aires",
    "country": "Argentina",
    "lat": -34.8222,
    "lon": -58.5358
  },
  {
    "code": "BOG",
    "city": "Bogotá",
    "country": "Colombia",
    "lat": 4.7016,
    "lon": -74.1469
  },
  {
    "code": "SCL",
    "city": "Santiago",
    "country": "Chile",
    "lat": -33.393,
    "lon": -70.7858
  }
];
  // Financed emissions per £ held with each bank (kg CO2e per £ per year),
  // from MotherTree's 2021 analysis of UK banks.
  const BANKS = [
  {
    "key": "triodos",
    "label": "Triodos",
    "factor": 0.0317,
    "green": true
  },
  {
    "key": "co_op",
    "label": "The Co-operative Bank",
    "factor": 0.0328,
    "green": true
  },
  {
    "key": "nationwide",
    "label": "Nationwide",
    "factor": 0.0432,
    "green": false
  },
  {
    "key": "virgin_money",
    "label": "Virgin Money",
    "factor": 0.0517,
    "green": false
  },
  {
    "key": "starling",
    "label": "Starling",
    "factor": 0.061,
    "green": false
  },
  {
    "key": "metro_bank",
    "label": "Metro Bank",
    "factor": 0.0694,
    "green": false
  },
  {
    "key": "lloyds",
    "label": "Lloyds",
    "factor": 0.0704,
    "green": false
  },
  {
    "key": "halifax",
    "label": "Halifax",
    "factor": 0.0704,
    "green": false
  },
  {
    "key": "monzo",
    "label": "Monzo",
    "factor": 0.1088,
    "green": false
  },
  {
    "key": "natwest",
    "label": "NatWest",
    "factor": 0.1295,
    "green": false
  },
  {
    "key": "rbs",
    "label": "RBS",
    "factor": 0.1295,
    "green": false
  },
  {
    "key": "santander",
    "label": "Santander",
    "factor": 0.1742,
    "green": false
  },
  {
    "key": "chase",
    "label": "Chase",
    "factor": 0.1897,
    "green": false
  },
  {
    "key": "hsbc",
    "label": "HSBC",
    "factor": 0.217,
    "green": false
  },
  {
    "key": "first_direct",
    "label": "First Direct",
    "factor": 0.217,
    "green": false
  },
  {
    "key": "barclays",
    "label": "Barclays",
    "factor": 0.2376,
    "green": false
  }
];

  // Workplace pension providers' default-fund carbon footprint: Scope 1+2
  // tonnes CO2e per £1m invested, from each scheme's own climate (TCFD)
  // report. Most figures cover listed equities and bonds only. "other" is
  // the average across 20 major UK workplace schemes. Add a provider only
  // with a figure from its latest report, and update these each year.
  const PENSION_PROVIDERS = [
    { key: "aegon", label: "Aegon", tPerMillion: 38.7, source: "Aegon Master Trust climate disclosure 2024-25 (BlackRock LifePath Flexi default, Dec 2024)" },
    { key: "aon", label: "Aon", tPerMillion: 26.1, source: "Aon MasterTrust TCFD report 2025 (Managed Core Retirement Pathway, equities and corporate bonds, Dec 2024)" },
    { key: "aviva", label: "Aviva", tPerMillion: 65, source: "Aviva Master Trust TCFD report 2025 (My Future Focus Growth, Sep 2024)" },
    { key: "fidelity", label: "Fidelity", tPerMillion: 29.3, source: "Fidelity Master Trust TCFD report 2025 (FutureWise target date funds, Dec 2024)" },
    { key: "lg", label: "Legal & General", tPerMillion: 61.7, source: "L&G Mastertrust Sustainability Report 2025 (Target Date Funds growth phase, incl. government bonds, Mar 2025)" },
    { key: "nest", label: "Nest", tPerMillion: 32.7, source: "Nest TCFD report 2024/25 (default strategy, Mar 2025)" },
    { key: "now", label: "NOW: Pensions", tPerMillion: 52.0, source: "NOW: Pensions TCFD report 2024, as reported by NOW: Pensions" },
    { key: "peoples", label: "The People's Pension", tPerMillion: 31.3, source: "The People's Pension TCFD report 2024 (Global Investments fund; a 53% cut of 35.3 t leaves ~31.3 t)" },
    { key: "royal_london", label: "Royal London", tPerMillion: 56.3, source: "Royal London TCFD product report Dec 2025 (Balanced Lifestyle Strategy, 42.0 t per US$1m at ~$1.34 to £1)" },
    { key: "smart", label: "Smart Pension", tPerMillion: 75.4, source: "Smart Pension Master Trust TCFD report 2025 (main default growth fund, Jun 2025)" },
    { key: "standard_life", label: "Standard Life", tPerMillion: 34.2, source: "Standard Life DC Master Trust TCFD report 2026 (listed equity & credit, 2025)" },
    { key: "tpt", label: "TPT Retirement Solutions", tPerMillion: 28.5, source: "TPT TCFD report 2025 (DC listed equity & corporate bonds, Sep 2025)" },
    { key: "uss", label: "USS (universities)", tPerMillion: 44.2, source: "USS TCFD report 2025 (non-sovereign assets, Dec 2024)" },
    // Unfunded defined-benefit scheme: pensions are paid from government
    // funds, not from invested assets, so it doesn't finance company
    // emissions and isn't counted.
    { key: "nhs", label: "NHS Pension Scheme", tPerMillion: 0, unfunded: true, source: "NHS Pension Scheme: an unfunded defined-benefit scheme paid from government funds, with no invested fund behind it (NHS Business Services Authority), so it isn't counted" },
    { key: "other", label: "Other / not sure", tPerMillion: 61.1, source: "Corporate Adviser ESG in DC Pensions Report 2024 (average of 20 master trusts and GPPs)" },
  ];
  // A climate-focused pension fund, used to size the "switch fund" saving:
  // Nest Ethical Fund, Scope 1+2 (Nest TCFD report 2024/25).
  // Our rating from MotherTree's figures (kg CO2e per £ held per year).
  const BANK_RATING_BANDS = [
    { max: 0.045, key: "vgood", label: "Very good" },
    { max: 0.075, key: "good", label: "Good" },
    { max: 0.15, key: "bad", label: "Bad" },
    { max: Infinity, key: "vbad", label: "Very bad" },
  ];
  // Which? and Reclaim Finance, "Which? puts major high-street banks in
  // 'red' warning category" (5 October 2023): fossil-fuel policies of 13
  // current account providers. green = Which? Eco Provider. Monzo wasn't
  // assessed.
  const WHICH_BANK_RATINGS = {
    triodos: "green", co_op: "green", nationwide: "green",
    virgin_money: "amber", starling: "amber", metro_bank: "amber",
    lloyds: "red", halifax: "red", natwest: "red", rbs: "red", santander: "red",
    chase: "red", hsbc: "red", first_direct: "red", barclays: "red",
  };
  // Make My Money Matter, Climate Action Report 2025 (February 2025):
  // the 12 largest UK workplace pension providers scored out of 10 on
  // climate commitments, targets, fossil fuels, deforestation and more.
  // Bands: 7.5+ Good, 5.0-7.4 Adequate, 2.5-4.9 Inadequate, under 2.5 Poor.
  const PENSION_CLIMATE_RANKING = [
    { key: "nest", label: "Nest", rank: "1st", score: 5.8 },
    { key: "aviva", label: "Aviva", rank: "=2nd", score: 5.5 },
    { key: "now", label: "NOW: Pensions", rank: "=2nd", score: 5.5 },
    { key: "smart", label: "Smart Pension", rank: "4th", score: 5.4 },
    { key: "lg", label: "Legal & General", rank: "5th", score: 4.8 },
    { key: "", label: "Scottish Widows", rank: "6th", score: 4.7 },
    { key: "aegon", label: "Aegon", rank: "7th", score: 4.6 },
    { key: "", label: "Cushon", rank: "8th", score: 3.9 },
    { key: "peoples", label: "The People's Pension", rank: "9th", score: 3.7 },
    { key: "fidelity", label: "Fidelity", rank: "10th", score: 3.6 },
    { key: "standard_life", label: "Standard Life", rank: "11th", score: 3.5 },
    { key: "royal_london", label: "Royal London", rank: "12th", score: 3.3 },
  ];
  const CASS_URL = "https://www.currentaccountswitch.co.uk/";

  // Hand-picked services shown on each category's guide page. "when" says
  // who an item suits once their survey is finished (linkFits in app.js). Give an item a
  // "ref" URL (an affiliate or referral link) and it's used instead of "url",
  // the tile gets an "Affiliate" tag and the disclosure line changes to say
  // so. "affiliate" notes a programme we've applied to but has no link yet.
  const USEFUL_LINKS = {
    meals: {
      eyebrow: "Make it easy",
      title: "Plant-forward food, delivered",
      items: [
        { label: "Riverford", affiliate: "pending: Awin", url: "https://www.riverford.co.uk/", tone: "leaf", tags: ["Organic", "UK farms"], note: "Seasonal veg and recipe boxes, straight from the farm." },
        { label: "Abel & Cole", affiliate: "pending: Awin", url: "https://www.abelandcole.co.uk/", tone: "amber", tags: ["Organic", "Recipe boxes"], note: "Fruit, veg and plant-based recipe kits to your door." },
        { label: "Oddbox", affiliate: "pending: Impact", url: "https://www.oddbox.co.uk/", tone: "plum", tags: ["Cuts waste", "Good value"], note: "Wonky and surplus fruit and veg rescued from the bin." },
        { label: "Fork Ranger", url: "https://www.forkranger.com/", tone: "sky", tags: ["Free app", "Veggie recipes"], note: "Quick vegetarian recipes with a ready-made shopping list." },
      ],
    },
    commute: {
      eyebrow: "Leave the car, or change it",
      title: "Train, bike or electric",
      // "vehicle" items also show on the commute "If you must drive" pop-up.
      // "when" says who they suit (see linkFits in app.js): "train" for people
      // who drive or bus, "cycle" for commutes short enough to walk or cycle,
      // "ev" for people who drive a petrol or diesel car.
      items: [
        { label: "Trainline", when: "train", affiliate: "pending: Partnerize", url: "https://www.thetrainline.com/", tone: "leaf", tags: ["Times & tickets", "Railcards"], note: "Find trains, split tickets and season tickets for your commute." },
        { label: "Cyclescheme", topic: "vehicle", when: "cycle", url: "https://www.cyclescheme.co.uk/", tone: "sky", tags: ["Cycle to Work", "Tax-free"], note: "Get a bike or e-bike through your employer's Cycle to Work scheme, paid from your salary before tax." },
        { label: "Green Commute Initiative", topic: "vehicle", when: "cycle", url: "https://www.greencommuteinitiative.uk/", tone: "leaf", tags: ["Cycle to Work", "E-bikes"], note: "A not-for-profit Cycle to Work scheme with no upper limit, popular for e-bikes and cargo bikes." },
        { label: "Octopus EV", topic: "vehicle", when: "ev", url: "https://octopusev.com/", tone: "plum", tags: ["Salary sacrifice", "Electric cars"], note: "Lease an electric car through your employer, paid from your salary before tax." },
        { label: "NHS Fleet Solutions", topic: "vehicle", when: "ev", url: "https://www.nhsfleetsolutions.co.uk/", tone: "amber", tags: ["NHS staff", "Salary sacrifice"], note: "The NHS's own salary-sacrifice car scheme, including electric cars, for NHS staff." },
      ],
    },
    flights: {
      eyebrow: "Swap the plane",
      title: "Go by train instead",
      items: [
        { label: "Eurostar", when: "eurostar", affiliate: "pending: Partnerize", url: "https://www.eurostar.com/uk-en", tone: "amber", tags: ["City centre to centre"], note: "London to Paris, Brussels and Amsterdam in a few hours." },
        { label: "Trainline", when: "rail", affiliate: "pending: Partnerize", url: "https://www.thetrainline.com/", tone: "leaf", tags: ["UK & Europe"], note: "Book trains across the UK and Europe in one place." },
        { label: "The Man in Seat 61", when: "rail_far", url: "https://www.seat61.com/", tone: "sky", tags: ["Free guides"], note: "Step-by-step guides to reaching almost anywhere by rail." },
      ],
    },
    energy: {
      eyebrow: "Two-minute switch",
      title: "Power your home with renewables",
      items: [
        { label: "Good Energy", url: "https://www.goodenergy.co.uk/", tone: "leaf", tags: ["100% renewable", "UK generators"], note: "Electricity bought direct from UK wind, solar and hydro." },
        { label: "Ecotricity", affiliate: "pending: Webgains", url: "https://www.ecotricity.co.uk/", tone: "sky", tags: ["Green gas", "Not-for-dividend"], note: "Profits go into building new renewables." },
        { label: "Octopus Energy", url: "https://octopus.energy/", tone: "plum", tags: ["Smart tariffs", "EV & heat pumps"], note: "Renewable tariffs plus cheap off-peak power." },
      ],
    },
    banking: {
      eyebrow: "Seven-day switch",
      title: "Move to a greener bank",
      items: [
        { label: "Triodos", bank: "triodos", url: "https://www.triodos.co.uk/current-accounts/current-account", tone: "leaf", tags: ["Top rated", "Ethical lending"], note: "Only lends to social and environmental projects." },
        { label: "The Co-operative Bank", bank: "co_op", url: "https://www.co-operativebank.co.uk/products/bank-accounts/switch-to-us/", tone: "sky", tags: ["Which? Eco Provider"], note: "Ethical policy rules out fossil-fuel finance." },
        { label: "Nationwide", bank: "nationwide", url: "https://www.nationwide.co.uk/current-accounts/switch/", tone: "amber", tags: ["Which? Eco Provider", "Member-owned"], note: "Building society that lends mainly for UK homes." },
      ],
    },
  };


  const GREEN_PENSION_T_PER_MILLION = 21;

  // Per-category "why / how to reduce" content and suggested habits.
  const EXPLAINERS = {
  "meals": {
    "title": "Meals and diet",
    "fact": "A single beef portion can emit more than a week of plant-based meals.",
    "icon": "🍽️",
    "why": "What you eat is usually the single biggest lever in your personal footprint. Food production — especially animal agriculture — drives a large share of global emissions, plus land and water use. The good news: small, repeated swaps beat rare drastic changes.",
    "sections": [
      {
        "heading": "Cut red meat first",
        "body": "Beef and lamb are outliers — a single beef portion can emit more than a week of plant-based meals. If you eat red meat, replacing 2–3 of those meals a week with chicken, fish, or a plant-based option is the highest-impact change you can make."
      },
      {
        "heading": "Rethink dairy if you're vegetarian",
        "dynamicKey": "cheeseDairy",
        "body": "Once red meat is gone, cheese and dairy become the dominant food emission. Hard cheeses (cheddar, parmesan, mozzarella) are the worst offenders. Try oat or soy milk, nutritional yeast for cheesy flavour, and reserve cheese for meals where it really matters."
      },
      {
        "heading": "Eat more plants, not necessarily 100%",
        "body": "You don't have to go fully vegan to see gains. Two or three plant-based days a week already captures most of the benefit. Build a short list of go-to plant-based recipes you actually enjoy so the swap sticks."
      },
      {
        "heading": "Tackle food waste",
        "body": "Roughly a third of food is wasted, and wasted food means wasted emissions. Meal-plan, shop with a list, store food properly, and use leftovers. Cutting your waste by even 10% noticeably lowers your footprint."
      }
    ],
    "habits": [
      {
        "id": "meatless_mon",
        "label": "Meatless Monday",
        "tip": "One fully plant-based day each week to start."
      },
      {
        "id": "beef_cap",
        "label": "Cap beef to 1×/week",
        "tip": "Limit red-meat days rather than cutting cold turkey."
      },
      {
        "id": "plant_recipes",
        "label": "Learn 3 plant-based recipes",
        "tip": "Having go-tos makes the swap effortless."
      },
      {
        "id": "oat_milk",
        "label": "Switch to plant milk",
        "tip": "Oat milk has {{oat_cut}} less impact than dairy."
      },
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Cuts impulse buys and food waste together."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge once a week."
      }
    ]
  },
  "commute": {
    "title": "Commute and travel",
    "fact": "An electric car emits {{ev_share}} as much per kilometre as a petrol one on today's grid.",
    "icon": "🚗",
    "why": "How you get around day-to-day adds up fast. A petrol car commute is one of the largest personal emission sources, and it repeats 200+ times a year — so even small shifts compound into big savings.",
    "sections": [
      {
        "heading": "Drive less, not never",
        "body": "The biggest wins come from replacing car trips, not eliminating driving entirely. One or two work-from-home days, or swapping the car for transit or cycling on short trips, can cut your commute footprint by 20–40%.",
        "dynamicKey": "commuteSwap"
      },
      {
        "heading": "Pick the right alternative",
        "body": "Cycling and walking are zero-emission and add health benefits. Trains and buses spread emissions across many passengers — a full bus emits far less per person than a single-occupancy car. For trips under 5km, these are usually viable."
      },
      {
        "dynamicKey": "ifDriving",
        "heading": "If you must drive",
        "body": "Combine errands into one trip, keep tyres inflated, and avoid idling. When it's time to replace your car, an electric vehicle emits {{ev_share}} as much per km on the current grid — and far less on a green tariff."
      },
      {
        "heading": "Rethink the trip itself",
        "body": "Can the meeting be a video call? Can two nearby errands merge into one journey? The cleanest kilometre is the one you never drive."
      },
      {
        "dynamicKey": "evCharging",
        "heading": "Charge it on green electricity",
        "body": "An electric car is only as clean as the electricity that charges it. Most charging happens at home, so how your electricity is produced matters most: on a 100% renewable tariff, the miles you charge at home are close to zero-carbon. Check your tariff (it's on your bill or in your supplier's app), switch to a green one if it isn't, and charge overnight, when the grid is cleanest and cheapest."
      }
    ],
    "habits": [
      {
        "id": "wfh_day",
        "label": "1 WFH day/week",
        "tip": "Removes a full commute day from your footprint."
      },
      {
        "id": "cycle_short",
        "label": "Cycle trips under 3km",
        "tip": "Replace short car hops with a bike."
      },
      {
        "id": "transit_day",
        "label": "Transit 2×/week",
        "tip": "Take the bus or train on chosen days."
      },
      {
        "id": "errand_batch",
        "label": "Batch errands",
        "tip": "Group trips to avoid repeated journeys."
      },
      {
        "id": "no_idle",
        "label": "No idling",
        "tip": "Turn off the engine when stopped."
      },
      {
        "id": "ev_next",
        "label": "Plan EV for next car",
        "tip": "Research models and charging options early."
      }
    ]
  },
  "flights": {
    "title": "Flights",
    "fact": "A London–New York return in economy is about {{ny_t}} t CO₂e, roughly {{ny_share}} of a yearly 1.5°C budget.",
    "icon": "✈️",
    "why": "Flying is often the largest single chunk of a personal footprint. One long-haul return flight can emit more than an entire year of driving. Because flights are occasional but huge, they can quietly dominate your annual total.",
    "sections": [
      {
        "heading": "Fly less, and shorter",
        "body": "Every flight has a major impact. A London–New York return in economy is about {{ny_t}} tonnes CO₂e — roughly {{ny_share}} of one person's yearly 1.5°C budget. London–Paris and back by plane is about {{paris_plane}} kg; by Eurostar, about {{paris_train}} kg.",
        "dynamicKey": "flightTiers"
      },
      {
        "heading": "Take the train where you can",
        "body": "For routes under ~{{swap_km}} km, high-speed rail can be faster door-to-door once you factor in airport time, and emits a fraction as much. Many city pairs in Europe are well-served by rail.",
        "dynamicKey": "trainComparison"
      },
      {
        "heading": "Fly economy, direct, daytime",
        "body": "Economy seats spread the plane's emissions across more people. Business and first-class can double or triple your share. Direct flights avoid the extra emissions of multiple takeoffs, and daytime flights reduce contrail warming.",
        "dynamicKey": "cabinComparison"
      },
      {
        "heading": "Be cautious with offsets",
        "body": "Carbon offsets can help but aren't a free pass — many are low-quality. If you offset, choose verified schemes, and treat it as a last resort after reducing flights."
      }
    ],
    "habits": [
      {
        "id": "flight_budget",
        "label": "Set an annual flight cap",
        "tip": "e.g. max 1 short-haul flight/year."
      },
      {
        "id": "train_short",
        "label": "Train under {{swap_km}} km",
        "tip": "Default to rail for shorter routes."
      },
      {
        "id": "economy_only",
        "label": "Always fly economy",
        "tip": "Spreads emissions across more passengers."
      },
      {
        "id": "direct_flights",
        "label": "Prefer direct routes",
        "tip": "Avoid extra takeoff emissions."
      },
      {
        "id": "combine_trips",
        "label": "Combine multi-stop trips",
        "tip": "One longer trip beats several short ones."
      },
      {
        "id": "virtual_meeting",
        "label": "Virtual before flying",
        "tip": "Ask if a video call replaces the trip."
      }
    ]
  },
  "energy": {
    "title": "Home energy",
    "fact": "A renewable tariff can cut electricity emissions by {{green_cut}}, with no new equipment.",
    "icon": "⚡",
    "why": "Heating and powering your home runs every day of the year, so one good decision keeps paying off.",
    "sections": [
      {
        "heading": "Switch to a green tariff",
        "dynamicKey": "greenTariff",
        "body": "The biggest easy win: renewable power through the same sockets. It takes about ten minutes, once."
      },
      {
        "heading": "Use less, smartly",
        "dynamicKey": "useLess",
        "body": "Five small changes that add up. Put the ones you like on your daily habits."
      },
      {
        "heading": "Insulate and draught-proof",
        "dynamicKey": "insulate",
        "body": "Keep the heat you've paid for. Start with draughts, then the loft, then the walls."
      },
      {
        "heading": "Electrify heating when you can",
        "dynamicKey": "heatPump",
        "body": "A heat pump moves heat into your home instead of burning gas to make it. One to plan for when your boiler's due."
      }
    ],
    "habits": [
      {
        "id": "green_tariff",
        "label": "Switch to a green tariff",
        "tip": "One-time, huge ongoing impact."
      },
      {
        "id": "thermostat_1c",
        "label": "Lower thermostat 1°C",
        "tip": "~8% less heating energy."
      },
      {
        "id": "wash_30",
        "label": "Wash at 30°C",
        "tip": "Cuts laundry energy significantly."
      },
      {
        "id": "air_dry",
        "label": "Air-dry laundry",
        "tip": "Skip the tumble dryer when possible."
      },
      {
        "id": "led_bulbs",
        "label": "Switch to LEDs",
        "tip": "Replace bulbs as they go."
      },
      {
        "id": "standby_off",
        "label": "Kill standby power",
        "tip": "Turn devices fully off at night."
      }
    ]
  },
  "water": {
    "title": "Water",
    "fact": "A dripping tap can waste thousands of litres a year.",
    "icon": "💧",
    "why": "Treating and pumping water — and especially heating it — uses energy. It's a smaller slice of your footprint than food or energy, but the fixes are cheap, immediate, and often save money too.",
    "sections": [
      {
        "heading": "Cut hot water use",
        "body": "Hot water carries the energy cost of heating it. Shorter showers (aim for 4–5 minutes), low-flow showerheads, and washing in cold water all reduce both water and energy at once."
      },
      {
        "heading": "Fix leaks fast",
        "body": "A dripping tap can waste thousands of litres a year. Fixing leaks is cheap and stops a constant, invisible drain."
      },
      {
        "heading": "Be tap-aware",
        "body": "Turn the tap off while brushing teeth or soaping dishes. Only run full loads in dishwashers and washing machines — modern full-load cycles are more efficient than hand-washing."
      },
      {
        "heading": "Collect rainwater",
        "body": "If you have a garden, a water butt collects free rainwater for plants, cutting mains use in summer."
      }
    ],
    "habits": [
      {
        "id": "short_shower",
        "label": "4-minute showers",
        "tip": "Use a shower timer or a song."
      },
      {
        "id": "low_flow",
        "label": "Fit a low-flow showerhead",
        "tip": "One-time install, years of savings."
      },
      {
        "id": "tap_off",
        "label": "Tap off while brushing",
        "tip": "Saves up to 6L per brush."
      },
      {
        "id": "full_loads",
        "label": "Full loads only",
        "tip": "Run appliances only when full."
      },
      {
        "id": "fix_leaks",
        "label": "Fix drips within a week",
        "tip": "Don't let taps linger."
      },
      {
        "id": "rain_butt",
        "label": "Use a water butt",
        "tip": "Free rainwater for the garden."
      }
    ]
  },
  "pets": {
    "title": "Pets",
    "fact": "A medium dog's food can emit as much as a small car over a year.",
    "icon": "🐾",
    "why": "Pet food — especially meat-based diets — can make a surprising contribution. A medium dog's food can emit as much as a small car over a year. You don't need to give up a pet, but diet choices matter.",
    "sections": [
      {
        "heading": "Choose lower-impact pet food",
        "body": "Many premium pet foods use high-value cuts; others use by-products that would otherwise be wasted, which is far lower-impact. Look for brands that use by-product or sustainable proteins, and avoid beef-heavy formulas."
      },
      {
        "heading": "Feed the right amount",
        "body": "Overfeeding wastes food and causes obesity. Follow vet guidance on portion size — it's better for your pet and the planet."
      },
      {
        "heading": "Consider alternative proteins",
        "body": "Some brands now offer insect-based or plant-augmented dog food with a much lower footprint. Discuss suitability with your vet before switching."
      }
    ],
    "habits": [
      {
        "id": "sustainable_food",
        "label": "Switch to a by-product food",
        "tip": "Lower-impact protein, same nutrition."
      },
      {
        "id": "right_portion",
        "label": "Measure portions",
        "tip": "Avoid overfeeding and waste."
      },
      {
        "id": "no_beef_food",
        "label": "Avoid beef-based formulas",
        "tip": "Beef is the highest-impact meat."
      },
      {
        "id": "alt_protein",
        "label": "Try insect/alt protein",
        "tip": "Check with your vet first."
      },
      {
        "id": "buy_bulk",
        "label": "Buy in bulk",
        "tip": "Less packaging, fewer deliveries."
      }
    ]
  },
  "banking": {
    "title": "Banking and pensions",
    "fact": "The free Current Account Switch Service moves your account in 7 working days, with a guarantee.",
    "icon": "🏦",
    "why": "Your savings don't just sit in a vault — banks lend them out, and many finance fossil-fuel projects. This 'financed emission' can be one of your largest hidden contributions. Moving your money is a one-time action with a big ongoing effect.",
    "sections": [
      {
        "heading": "Check your bank's financing",
        "body": "Independent league tables rank UK banks by the emissions your money helps finance. Some high-street banks fund fossil fuels heavily; others (like Triodos and the Co-operative Bank) refuse to. Tap to see where your bank sits.",
        "dynamicKey": "bankLeague"
      },
      {
        "heading": "Switch your main account",
        "body": "The free Current Account Switch Service moves your balance, direct debits and standing orders to a new bank in 7 working days, protected by a guarantee. Tap for the link.",
        "dynamicKey": "switchAccount"
      },
      {
        "heading": "Move savings and pensions too",
        "body": "Savings accounts and especially pensions can be the biggest financed-emission lever. Ask your provider for a fossil-fuel-free or climate-focused fund. Tap to see how your pension provider ranks.",
        "dynamicKey": "savingsPensions"
      }
    ],
    "habits": [
      {
        "id": "check_bank",
        "label": "Look up your bank's rating",
        "tip": "Find its fossil-fuel financing score."
      },
      {
        "id": "switch_current",
        "label": "Switch current account",
        "tip": "Protected switching makes it easy."
      },
      {
        "id": "move_savings",
        "label": "Move savings to a green bank",
        "tip": "Redirect deposits from fossil fuels."
      },
      {
        "id": "pension_fund",
        "label": "Switch pension to ESG fund",
        "tip": "Often your single biggest lever."
      },
      {
        "id": "ask_provider",
        "label": "Ask your bank directly",
        "tip": "Pressure works alongside switching."
      }
    ]
  }
};
  const FLIGHT_TIERS = [
  {
    "tier": 1,
    "label": "Tier 1",
    "criteria": "No flights / year",
    "description": "Zero aviation emissions — the lowest-impact tier."
  },
  {
    "tier": 2,
    "label": "Tier 2",
    "criteria": "1–2 short-haul flights / year",
    "description": "Light flying. Short-haul = under ~{{short_km}} km per leg."
  },
  {
    "tier": 3,
    "label": "Tier 3",
    "criteria": "3–4 short-haul or 1–2 medium-haul flights / year",
    "description": "Moderate flying. Medium-haul = {{short_km}}–{{medium_km}} km."
  },
  {
    "tier": 4,
    "label": "Tier 4",
    "criteria": "≥5 short-haul, ≥3 medium-haul, or >1 long-haul flights / year",
    "description": "Heavy flying. Long-haul = over {{medium_km}} km. A single long-haul return can exceed your entire 1.5°C annual budget."
  }
];
  // Diet-specific replacements for the Meals explainer's sections + habits.
  const DIET_EXPLAINERS = {
  "red_meat_high": {
    "sections": [
      {
        "heading": "Drop a red-meat day or two",
        "body": "You're eating red meat more than twice a week — your single biggest food lever. Cutting to 1–2 red-meat days and filling the gap with chicken, fish or plant-based meals saves hundreds of kilograms a year, and about {{three_beef_days}} kg if three of them are beef days."
      },
      {
        "heading": "Choose chicken over beef",
        "body": "A beef day emits {{beef_vs_chicken}} a chicken day and {{beef_vs_vegan}} a vegan day. When you do keep meat, chicken or fish trims the impact sharply."
      },
      {
        "heading": "Build a few plant-based go-tos",
        "body": "Have 2–3 vegan meals you actually enjoy so the swap sticks rather than feeling like a sacrifice."
      },
      {
        "heading": "Tackle food waste",
        "body": "Roughly a third of food is wasted — wasted emissions. Meal-plan, shop with a list, and use leftovers to cut your footprint further."
      }
    ],
    "habits": [
      {
        "id": "red_meat_cap2",
        "label": "Cap red meat to 2×/week",
        "tip": "Limit red-meat days rather than cutting cold turkey."
      },
      {
        "id": "one_meatless_day",
        "label": "One meatless day/week",
        "tip": "Start with a single fully plant-based day."
      },
      {
        "id": "chicken_over_beef",
        "label": "Choose chicken over beef",
        "tip": "Swap the highest-impact meat first."
      },
      {
        "id": "plant_recipes",
        "label": "Learn 3 plant-based recipes",
        "tip": "Go-tos make the swap effortless."
      },
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Cuts impulse buys and food waste."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge."
      }
    ]
  },
  "red_meat_low": {
    "sections": [
      {
        "heading": "You're nearly there with red meat",
        "body": "Keeping red meat to 1–2 days a week is a strong start. Each extra red-meat day you swap out compounds into meaningful savings."
      },
      {
        "heading": "Replace one more red-meat day",
        "body": "Swapping a second weekly red-meat day for chicken, fish or a plant-based meal is your clearest next step."
      },
      {
        "heading": "Build plant-based go-tos",
        "body": "Two or three plant-based meals you enjoy turn the occasional swap into a habit."
      },
      {
        "heading": "Tackle food waste",
        "body": "Meal-plan, shop with a list, and use leftovers — cutting waste lowers footprint for free."
      }
    ],
    "habits": [
      {
        "id": "red_meat_one",
        "label": "Cap red meat at 1×/week",
        "tip": "Step down from your current 1–2 days."
      },
      {
        "id": "one_meatless_day",
        "label": "One meatless day/week",
        "tip": "Add a fully plant-based day."
      },
      {
        "id": "chicken_over_beef",
        "label": "Choose chicken over beef",
        "tip": "When you eat meat, pick the lower-impact one."
      },
      {
        "id": "plant_recipes",
        "label": "Learn 3 plant-based recipes",
        "tip": "Go-tos make the swap stick."
      },
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Cuts impulse buys and waste."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge."
      }
    ]
  },
  "other_meat": {
    "sections": [
      {
        "heading": "You've already cut red meat — great",
        "body": "Avoiding beef and lamb is the hardest part, and you've done it. Your remaining meat (chicken and fish) is lower-impact than red meat, but plants still beat it."
      },
      {
        "heading": "Add a plant-based day or two",
        "body": "Swapping 1–2 chicken or fish days a week for a vegan meal is your clearest next lever, since these are your highest-impact meals now."
      },
      {
        "heading": "Mind your fish sourcing",
        "body": "Choose sustainably caught, lower-impact fish. Some species and farming methods carry a much heavier footprint than others."
      },
      {
        "heading": "Tackle food waste",
        "body": "Meal-plan, shop with a list, and use leftovers to keep trimming your footprint."
      }
    ],
    "habits": [
      {
        "id": "one_meatless_day",
        "label": "One meatless day/week",
        "tip": "Swap a chicken/fish day for plants."
      },
      {
        "id": "plant_recipes",
        "label": "Learn 3 plant-based recipes",
        "tip": "Go-tos make the swap easy."
      },
      {
        "id": "sustainable_fish",
        "label": "Choose sustainable fish",
        "tip": "Check ratings before buying."
      },
      {
        "id": "oat_milk",
        "label": "Switch to plant milk",
        "tip": "Oat milk has {{oat_cut}} less impact than dairy."
      },
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Cuts impulse buys and waste."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge."
      }
    ]
  },
  "pescatarian": {
    "sections": [
      {
        "heading": "Pescatarian is already low-impact",
        "body": "Fish carries a smaller footprint than meat, which is a solid base. Plants still beat fish, though, so there's room to go further."
      },
      {
        "heading": "Add plant-based days",
        "body": "Swapping one or two fish days a week for a vegan meal is your clearest next step."
      },
      {
        "heading": "Mind your fish sourcing",
        "body": "Choose sustainably caught, lower-impact fish — some species and methods carry a far heavier footprint than others."
      },
      {
        "heading": "Watch dairy & cheese",
        "dynamicKey": "cheeseDairy",
        "body": "With meat off the menu, cheese and dairy are now your biggest food-emission driver. Try oat or soy milk and reserve hard cheeses for meals where they matter."
      }
    ],
    "habits": [
      {
        "id": "fish_free_day",
        "label": "One fish-free day/week",
        "tip": "Swap a fish day for plants."
      },
      {
        "id": "plant_recipes",
        "label": "Learn 3 plant-based recipes",
        "tip": "Go-tos make the swap easy."
      },
      {
        "id": "sustainable_fish",
        "label": "Choose sustainable fish",
        "tip": "Check ratings before buying."
      },
      {
        "id": "oat_milk",
        "label": "Switch to plant milk",
        "tip": "{{oat_cut}} less impact than dairy."
      },
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Cuts impulse buys and waste."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge."
      }
    ]
  },
  "veggie": {
    "sections": [
      {
        "heading": "Cheese & dairy are now your biggest lever",
        "dynamicKey": "cheeseDairy",
        "body": "With meat and fish off the menu, dairy — especially cheese — dominates your food emissions. This is where your gains are."
      },
      {
        "heading": "Swap dairy for plant milks",
        "body": "Oat and soy milk have {{oat_cut}} less impact than cow's milk. An easy, high-frequency swap."
      },
      {
        "heading": "Use nutritional yeast for cheesy flavour",
        "body": "Hard cheeses like cheddar and parmesan are the worst offenders. Nutritional yeast gives a savoury, cheesy hit at a fraction of the footprint."
      },
      {
        "heading": "Tackle food waste",
        "body": "Meal-plan, shop with a list, and use leftovers to keep trimming your footprint."
      }
    ],
    "habits": [
      {
        "id": "oat_milk",
        "label": "Switch to plant milk",
        "tip": "Oat/soy {{oat_cut}} less impact than dairy."
      },
      {
        "id": "less_cheese",
        "label": "Cut cheese by half",
        "tip": "Reserve it for meals where it matters."
      },
      {
        "id": "nutritional_yeast",
        "label": "Try nutritional yeast",
        "tip": "Cheesy flavour at a fraction of the footprint."
      },
      {
        "id": "plant_recipes",
        "label": "Learn 3 vegan recipes",
        "tip": "Move toward more fully plant-based days."
      },
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Cuts impulse buys and waste."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge."
      }
    ]
  },
  "vegan": {
    "sections": [
      {
        "heading": "Your diet is already the lowest-impact 🌱",
        "body": "A vegan diet has the lowest food footprint of any eating pattern. Your remaining food gains are smaller and come from how you eat, not what."
      },
      {
        "heading": "Focus on food waste",
        "body": "About a third of food is wasted, and wasted food is wasted emissions. Meal-planning and using leftovers is your biggest remaining food lever."
      },
      {
        "heading": "Eat seasonal & local",
        "body": "Choosing in-season, locally grown produce cuts transport and storage emissions — and usually tastes better."
      },
      {
        "heading": "Look beyond food",
        "body": "With your diet sorted, your largest opportunities are likely in other categories — commuting, flights, energy or banking. Check those next."
      }
    ],
    "habits": [
      {
        "id": "meal_plan",
        "label": "Meal-plan weekly",
        "tip": "Your biggest remaining food lever."
      },
      {
        "id": "leftover_night",
        "label": "Weekly leftover night",
        "tip": "Use up what's in the fridge."
      },
      {
        "id": "seasonal_produce",
        "label": "Eat seasonal produce",
        "tip": "Cuts transport and storage emissions."
      },
      {
        "id": "local_first",
        "label": "Shop local where possible",
        "tip": "Shorter supply chains, fresher food."
      },
      {
        "id": "waste_audit",
        "label": "Track food waste a week",
        "tip": "See where your waste really comes from."
      },
      {
        "id": "bulk_pantry",
        "label": "Buy beans & grains in bulk",
        "tip": "Less packaging, fewer deliveries."
      }
    ]
  }
};
  // Habits that are one-off goals (with a deadline) rather than daily ones.
  // Assumptions the app's sums use (all editable on the admin Inputs page).
  const ASSUMPTIONS = {
    HEAT_PUMP_COP: 3, // kWh of heat per kWh of electricity
    LAND_ROUTE_UPLIFT: 1.25, // straight line between two towns -> road or rail distance
    PARIS_FLIGHT_KG: 123, // London–Paris return by plane, per person (Eurostar)
    PARIS_TRAIN_KG: 4, // London–Paris return by Eurostar, per person (Eurostar)
    TREE_KG: 20, // CO2 a mature tree absorbs in a year
    PHONE_KG: 61, // making a smartphone and charging it for a year
    ACTIVE_TRAVEL_MAX_KM: 10, // one way; beyond this, train or bus is the realistic swap (and counts as a green commute)
    SHORT_HAUL_KM: 1500, // flight tiers: short-haul is under this
    TRAIN_SWAP_MAX_KM: 700, // flights up to this can realistically go by train
    MEDIUM_HAUL_MAX_KM: 4000, // flight tiers: medium-haul is up to this, long-haul beyond
    WATER_CUT: 0.2, // realistic share of water saved
    WATER_CUT_MAX: 0.4,
    PET_FOOD_CUT: 0.25, // realistic cut from lower-impact pet food
    PET_FOOD_CUT_MAX: 0.5,
    DAIRY_MILK_KG: 3.15, // per litre (Poore & Nemecek 2018)
    OAT_MILK_KG: 0.9,
    CHEESE_KG: 23.88, // per kg of cheese (Poore & Nemecek 2018)
    UK_TOTAL_KG: (699201.9 / 68265) * 1000, // full UK footprint per person (Defra 2023)
    EXAMPLE_SAVINGS: 5000, // £ in a bank, for the Greener switches example
    CAR_LIFE_YEARS: 14, // a car's making is spread over this many years (UK scrappage age)
  };

  // Every figure the admin can change on the Inputs page (#/inputs). "path"
  // points at the value in this file: NAME, NAME.field or LIST[key].field.
  // "asOf" is when the source was published and "every" how many months
  // until a new edition is due, for the update reminders.
  const DESNZ_2026 = "UK Government GHG conversion factors 2026 (DESNZ), incl. well-to-tank";
  const DESNZ_FLIGHTS = "UK Government GHG conversion factors 2026 (DESNZ, same as 2025), business travel air with radiative forcing, plus well-to-tank";
  const DEFRA_FOOTPRINT = "Defra UK carbon footprint 2023 (published June 2026) ÷ ONS mid-2023 UK population (68.265m)";
  const PN2018 = "Poore & Nemecek (2018), Science 360:987, global mean per kg of product (via Our World in Data)";
  const CR2025 = "Choręziak & Rzymski (2025), Nutrients 17:1377: measured daily footprint of the diet group";
  const INPUT_DEFS = [
    { group: "Picture it", key: "pi_tree", label: "CO₂ a mature tree absorbs", unit: "kg CO₂ a year", path: "EVERYDAY_COMPARISONS.treeKgYear", source: "Arbor Day Foundation: about 48 lb (22 kg) a year", asOf: "2026-11", every: 24 },
    { group: "Picture it", key: "pi_phone", label: "Electricity for one full phone charge", unit: "kWh", path: "EVERYDAY_COMPARISONS.phoneKwh", source: "US EPA, Greenhouse Gas Equivalencies Calculator: calculations and references", asOf: "2026-11", every: 24 },
    { group: "Benchmark", key: "budget", label: "1.5°C budget per person", unit: "kg CO₂e a year", path: "BUDGET_YEARLY", source: "About 2.5 t per person per year by 2030 (Hot or Cool Institute, 1.5-Degree Lifestyles, 2021)" },
    { group: "Food", key: "food_vegan_day", label: "Vegan day", unit: "kg CO₂e a day", path: "MEAL_OPTIONS[vegan].factor", source: CR2025, asOf: "2025-04", every: 36 },
    { group: "Food", key: "food_veggie_day", label: "Vegetarian day", unit: "kg CO₂e a day", path: "MEAL_OPTIONS[veggie].factor", source: CR2025 + ". Meat days are this plus a portion of meat.", asOf: "2025-04", every: 36 },
    { group: "Food", key: "food_fish_day", label: "Fish day", unit: "kg CO₂e a day", path: "MEAL_OPTIONS[fish].factor", source: CR2025 + " (fish-eater group)", asOf: "2025-04", every: 36 },
    { group: "Food", key: "meat_chicken", label: "Chicken (poultry meat)", unit: "kg CO₂e per kg", path: "MEAT_PER_KG.chicken", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Food", key: "meat_pork", label: "Pork (pig meat)", unit: "kg CO₂e per kg", path: "MEAT_PER_KG.pork", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Food", key: "meat_beef", label: "Beef (beef herd)", unit: "kg CO₂e per kg", path: "MEAT_PER_KG.beef", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Food", key: "meat_lamb", label: "Lamb and mutton", unit: "kg CO₂e per kg", path: "MEAT_PER_KG.lamb", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Food", key: "portion", label: "Meat in a main meal", unit: "kg", path: "PORTION", source: "Survey assumption: a medium 150 g portion" },
    { group: "Food", key: "eat_out", label: "Eating out", unit: "× a home-cooked day", path: "EAT_OUT_MULTIPLIER", source: "RESOLVE working paper 02-10" },
    { group: "Food", key: "waste_low", label: "Food waste: hardly any (under 3%)", unit: "× food", path: "FOOD_WASTE[low].multiplier", source: "Midpoint of the bracket, as 1 ÷ (1 − share wasted)" },
    { group: "Food", key: "waste_some", label: "Food waste: a little (3–10%)", unit: "× food", path: "FOOD_WASTE[some].multiplier", source: "Midpoint of the bracket, as 1 ÷ (1 − share wasted)" },
    { group: "Food", key: "waste_high", label: "Food waste: a fair amount (10–25%)", unit: "× food", path: "FOOD_WASTE[high].multiplier", source: "Midpoint of the bracket, as 1 ÷ (1 − share wasted)" },
    { group: "Food", key: "waste_severe", label: "Food waste: a lot (over 25%)", unit: "× food", path: "FOOD_WASTE[severe].multiplier", source: "As 1 ÷ (1 − share wasted)" },
    { group: "Travel", key: "train", label: "Train (national rail)", unit: "kg CO₂e per km", path: "COMMUTE_MODES[train].factor", source: DESNZ_2026, asOf: "2026-06", every: 12 },
    { group: "Travel", key: "tube", label: "Tube (London Underground)", unit: "kg CO₂e per km", path: "COMMUTE_MODES[tube].factor", source: DESNZ_2026, asOf: "2026-06", every: 12 },
    { group: "Travel", key: "bus", label: "Bus", unit: "kg CO₂e per km", path: "COMMUTE_MODES[bus].factor", source: DESNZ_2026 + " (average local bus)", asOf: "2026-06", every: 12 },
    { group: "Travel", key: "ev", label: "Electric car", unit: "kg CO₂e per km", path: "COMMUTE_MODES[ev].factor", source: DESNZ_2026 + " (battery electric, average car)", asOf: "2026-06", every: 12 },
    { group: "Travel", key: "car_petrol", label: "Petrol car", unit: "kg CO₂e per km", path: "COMMUTE_MODES[car_petrol].factor", source: DESNZ_2026 + " (average car). Also used for every “the same as driving” figure.", asOf: "2026-06", every: 12 },
    { group: "Travel", key: "car_diesel", label: "Diesel car", unit: "kg CO₂e per km", path: "COMMUTE_MODES[car_diesel].factor", source: DESNZ_2026 + " (average car)", asOf: "2026-06", every: 12 },
    { group: "Cars", key: "car_life", label: "A car's making is spread over", unit: "years", path: "ASSUMPTIONS.CAR_LIFE_YEARS", source: "SMMT: average age of a car when scrapped in the UK, 13.9 years (2015). Scrap-car firms report about 16–17 years in 2024–25; ICCT uses 18 years for Europe, counting cars exported abroad.", asOf: "2015-06" },
    { group: "Travel", key: "motorcycle", label: "Motorcycle", unit: "kg CO₂e per km", path: "COMMUTE_MODES[motorcycle].factor", source: "No source recorded yet" },
    { group: "Travel", key: "coach", label: "Coach", unit: "kg CO₂e per km", path: "TRAVEL_MODES[coach].factor", source: DESNZ_2026, asOf: "2026-06", every: 12 },
    { group: "Travel", key: "intl_rail", label: "International train", unit: "kg CO₂e per km", path: "TRAVEL_MODES[intl_rail].factor", source: DESNZ_2026 + " (international rail, e.g. Eurostar)", asOf: "2026-06", every: 12 },
    { group: "Travel", key: "land_uplift", label: "Road or rail distance vs straight line", unit: "×", path: "ASSUMPTIONS.LAND_ROUTE_UPLIFT", source: "App assumption: roads and railways wind. Checked against London–Exeter, London–Paris and Manchester–Edinburgh." },
    { group: "Flights", key: "fly_domestic", label: "Domestic UK flight", unit: "kg CO₂e per km", path: "FLIGHT_DOMESTIC_FACTOR", source: DESNZ_FLIGHTS + " (average passenger)", asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_short_economy", label: "Short-haul economy", unit: "kg CO₂e per km", path: "CABINS[economy].short", source: DESNZ_FLIGHTS, asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_short_premium", label: "Short-haul premium economy", unit: "kg CO₂e per km", path: "CABINS[premium].short", source: DESNZ_FLIGHTS + ". DESNZ has no short-haul premium, so this uses economy.", asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_short_business", label: "Short-haul business", unit: "kg CO₂e per km", path: "CABINS[business].short", source: DESNZ_FLIGHTS, asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_short_first", label: "Short-haul first", unit: "kg CO₂e per km", path: "CABINS[first].short", source: DESNZ_FLIGHTS + ". DESNZ has no short-haul first, so this uses business.", asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_long_economy", label: "Long-haul economy", unit: "kg CO₂e per km", path: "CABINS[economy].long", source: DESNZ_FLIGHTS, asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_long_premium", label: "Long-haul premium economy", unit: "kg CO₂e per km", path: "CABINS[premium].long", source: DESNZ_FLIGHTS, asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_long_business", label: "Long-haul business", unit: "kg CO₂e per km", path: "CABINS[business].long", source: DESNZ_FLIGHTS, asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_long_first", label: "Long-haul first", unit: "kg CO₂e per km", path: "CABINS[first].long", source: DESNZ_FLIGHTS, asOf: "2026-06", every: 12 },
    { group: "Flights", key: "fly_long_km", label: "Long-haul starts at", unit: "km", path: "FLIGHT_LONG_HAUL_KM", source: "DESNZ definition: short-haul is up to 3,700 km" },
    { group: "Flights", key: "fly_uplift", label: "Routing uplift on flight distance", unit: "×", path: "FLIGHT_DISTANCE_UPLIFT", source: "DESNZ guidance: add 8% for indirect routes and holding" },
    { group: "Flights", key: "paris_plane", label: "London–Paris return by plane", unit: "kg CO₂e per person", path: "ASSUMPTIONS.PARIS_FLIGHT_KG", source: "Eurostar (independently commissioned figures)" },
    { group: "Flights", key: "paris_train", label: "London–Paris return by Eurostar", unit: "kg CO₂e per person", path: "ASSUMPTIONS.PARIS_TRAIN_KG", source: "Eurostar (independently commissioned figures). The train-vs-plane ratio for other trips comes from these two." },
    { group: "Home", key: "electricity", label: "Grid electricity", unit: "kg CO₂e per kWh", path: "ELECTRICITY_FACTOR", source: "UK Government GHG conversion factors 2026 (DESNZ, full set): generated 0.13096 + transmission & distribution 0.01299 + well-to-tank generation 0.03682 + well-to-tank T&D 0.00359", asOf: "2026-06", every: 12 },
    { group: "Home", key: "electricity_green", label: "Renewable tariff electricity", unit: "kg CO₂e per kWh", path: "GREEN_ELECTRICITY_FACTOR", source: "Lifecycle emissions of UK wind, solar and hydro (IPCC AR5 WGIII Annex III medians), weighted by 2025 generation (DESNZ Energy Trends 6.1: offshore wind 52,021 GWh, onshore wind 34,419, solar 20,125, hydro 5,386), plus network losses at the DESNZ 2026 ratio. Excludes bioenergy.", asOf: "2026-09", every: 12 },
    { group: "Home", key: "gas", label: "Mains gas", unit: "kg CO₂e per kWh", path: "GAS_FACTOR", source: "UK Government GHG conversion factors 2026 (DESNZ, full set): natural gas, gross CV 0.18231 + well-to-tank 0.03021", asOf: "2026-06", every: 12 },
    { group: "Home", key: "water", label: "Mains water", unit: "kg CO₂e per 1,000 L", path: "WATER_FACTOR", source: DESNZ_2026 + ": supply + treatment", asOf: "2026-06", every: 12 },
    { group: "Home", key: "heat_pump_cop", label: "Heat pump efficiency (COP)", unit: "kWh heat per kWh", path: "ASSUMPTIONS.HEAT_PUMP_COP", source: "App assumption for the “going all the way” saving" },
    { group: "Pets", key: "dog", label: "Dog", unit: "kg CO₂e a year", path: "DOG_YEARLY", source: "Average-sized dog, Mike Berners-Lee, How Bad Are Bananas? (2020 edition)" },
    { group: "Pets", key: "cat", label: "Cat", unit: "kg CO₂e a year", path: "CAT_YEARLY", source: "Average-sized cat, Mike Berners-Lee, How Bad Are Bananas? (2020 edition)" },
    { group: "Pets", key: "horse", label: "Horse or pony", unit: "kg CO₂e a year", path: "HORSE_YEARLY", source: "Wageningen University sport-horse greenhouse gas model (Animal, 2025): about 4.1 t a year before travel" },
    { group: "Pets", key: "small_pet", label: "Small pet (rabbit, guinea pig, bird, fish)", unit: "kg CO₂e a year", path: "SMALL_PET_YEARLY", source: "Rough estimate for food and bedding; no published study yet" },
  ];
  const SIZE_WORD = { small: "small", medium: "medium", large: "large or SUV" };
  // Where each part of a car's making comes from in the ICCT report (Bieker,
  // July 2021). Page numbers are as printed, then as a PDF reader shows them.
  const ICCT_CARS = "ICCT, A global comparison of the life-cycle GHG emissions of combustion engine and electric passenger cars (Bieker, July 2021)";
  const ICCT_WEIGHT = { small: "1,155 kg (small)", medium: "1,382 kg (lower medium)", large: "1,537 kg (SUV)" };
  const ICCT_PER_T = { petrol: "5.2", diesel: "5.2", hybrid: "5.2", phev: "5.7", ev: "4.7" };
  const ICCT_BATTERY = { phev: { small: "9.7 kWh", medium: "9.7 kWh", large: "13.8 kWh" }, ev: { small: "45 kWh", medium: "45 kWh", large: "70 kWh" } };
  const icctSource = (t, z) =>
    ICCT_CARS + ": " + ICCT_PER_T[t] + " t CO₂e per tonne of car for production and recycling" + (t === "phev" || t === "ev" ? " without the battery" : "") +
    " (Table A.1, p. 63 / PDF p. 69), times the average EU and UK weight of " + ICCT_WEIGHT[z] + " (p. 63 / PDF p. 69)" +
    (ICCT_BATTERY[t] ? ", plus a " + ICCT_BATTERY[t][z] + " battery (Table 2.4, p. 10 / PDF p. 16) at 60 kg CO₂e per kWh (p. 10 / PDF p. 16)" : "") +
    (t === "hybrid" ? ", plus a 1.5 kWh battery at 60 kg CO₂e per kWh. App assumption: the study counts full hybrids with petrol cars and adds no battery." : t === "petrol" || t === "diesel" ? ". No battery is added." : ".") +
    (t === "phev" && z === "small" ? " The study has no small plug-in hybrid, so this uses the lower-medium battery." : "");
  CAR_TYPES.forEach((t) => ["small", "medium", "large"].forEach((z) => INPUT_DEFS.push({ group: "Cars", key: "car_make_" + t.key + "_" + z, label: "Making a " + SIZE_WORD[z] + " " + t.label.toLowerCase() + " car", unit: "kg CO₂e", path: "CAR_TYPES[" + t.key + "].make_" + z, source: icctSource(t.key, z), asOf: "2021-07" })));
  CAR_TYPES.forEach((t) => ["small", "medium", "large"].forEach((z) => INPUT_DEFS.push({ group: "Cars", key: "car_drive_" + t.key + "_" + z, label: "Driving a " + SIZE_WORD[z] + " " + t.label.toLowerCase() + " car", unit: "kg CO₂e per km", path: "CAR_TYPES[" + t.key + "].drive_" + z, source: DESNZ_2026 + (t.key === "hybrid"
    ? ", cars by size (" + ({ small: "Small car", medium: "Medium car", large: "Large car" })[z] + "): 'Passenger vehicles' + 'WTT- pass vehs & travel- land' sheets. DESNZ has no market-segment figures for full hybrids."
    : ", cars by market segment (" + ({ small: "Supermini", medium: "Lower medium", large: "Dual purpose 4X4" })[z] + "): " + (t.key === "ev" ? "'UK electricity for EVs' + 'UK electricity T&D for EVs' + 'WTT- pass vehs & travel- land'" : t.key === "phev" ? "'Passenger vehicles' (its petrol) + 'UK electricity for EVs' + 'UK electricity T&D for EVs' + 'WTT- pass vehs & travel- land'" : "'Passenger vehicles' + 'WTT- pass vehs & travel- land'") + " sheets, the same segments as making the car."), asOf: "2026-06", every: 12 })));
  BANKS.forEach((b) => INPUT_DEFS.push({ group: "Banks", key: "bank_" + b.key, label: b.label, unit: "kg CO₂e per £ a year", path: "BANKS[" + b.key + "].factor", source: "MotherTree bank carbon emissions league table (2021)", asOf: "2021-06", every: 12 }));
  PENSION_PROVIDERS.filter((p) => !p.unfunded).forEach((p) => INPUT_DEFS.push({ group: "Pensions", key: "pension_" + p.key, label: p.label, unit: "t CO₂e per £1m", path: "PENSION_PROVIDERS[" + p.key + "].tPerMillion", source: p.source, asOf: "2025-06", every: 12 }));
  INPUT_DEFS.push(
    { group: "Pensions", key: "pension_green", label: "Climate-focused fund (saving benchmark)", unit: "t CO₂e per £1m", path: "GREEN_PENSION_T_PER_MILLION", source: "Nest Ethical Fund, Nest TCFD report 2024/25", asOf: "2025-06", every: 12 },
    { group: "Shared and assumed", key: "shop_clothes", label: "Assumed shopping: clothes and shoes", unit: "kg CO₂e a year", path: "ASSUMED_SHOPPING.clothesKg", source: DEFRA_FOOTPRINT, asOf: "2026-06", every: 12 },
    { group: "Shared and assumed", key: "shop_household", label: "Assumed shopping: household goods", unit: "kg CO₂e a year", path: "ASSUMED_SHOPPING.householdKg", source: DEFRA_FOOTPRINT, asOf: "2026-06", every: 12 },
    { group: "Shared and assumed", key: "shop_electronics", label: "Assumed shopping: electronics and phones", unit: "kg CO₂e a year", path: "ASSUMED_SHOPPING.electronicsKg", source: DEFRA_FOOTPRINT, asOf: "2026-06", every: 12 },
    { group: "Shared and assumed", key: "shop_hobbies", label: "Assumed shopping: hobbies and leisure", unit: "kg CO₂e a year", path: "ASSUMED_SHOPPING.hobbiesKg", source: DEFRA_FOOTPRINT, asOf: "2026-06", every: 12 },
    { group: "Shared and assumed", key: "shared_services", label: "Shared: public services", unit: "kg CO₂e a year", path: "SHARED_FOOTPRINT.publicServicesKg", source: DEFRA_FOOTPRINT, asOf: "2026-06", every: 12 },
    { group: "Shared and assumed", key: "shared_infra", label: "Shared: infrastructure and investment", unit: "kg CO₂e a year", path: "SHARED_FOOTPRINT.infrastructureKg", source: DEFRA_FOOTPRINT, asOf: "2026-06", every: 12 },
    { group: "Benchmark", key: "uk_total", label: "Full UK footprint per person", unit: "kg CO₂e a year", path: "ASSUMPTIONS.UK_TOTAL_KG", source: DEFRA_FOOTPRINT + ": total 699,201.9 kt", asOf: "2026-06", every: 12 },
    { group: "Savings assumptions", key: "active_max_km", label: "Walk or cycle commutes up to", unit: "km one way", path: "ASSUMPTIONS.ACTIVE_TRAVEL_MAX_KM", source: "App assumption: beyond this, the train or bus is the realistic swap. Also the green commute rule for Act 4: train, Tube and bus days count as green only on commutes longer than this" },
    { group: "Savings assumptions", key: "train_swap_km", label: "Train can replace flights up to", unit: "km", path: "ASSUMPTIONS.TRAIN_SWAP_MAX_KM", source: "App assumption: up to about 700 km the train is often as quick door to door. Used for the realistic flights saving and the train comparison." },
    { group: "Savings assumptions", key: "medium_haul_km", label: "Medium-haul flights go up to", unit: "km", path: "ASSUMPTIONS.MEDIUM_HAUL_MAX_KM", source: "App assumption for the flight tiers and the realistic flights saving (beyond this counts as long-haul)" },
    { group: "Savings assumptions", key: "short_haul_km", label: "Short-haul flights are under", unit: "km", path: "ASSUMPTIONS.SHORT_HAUL_KM", source: "App assumption for the flight tiers" },
    { group: "Savings assumptions", key: "water_cut", label: "Water: realistic cut", unit: "share (0–1)", path: "ASSUMPTIONS.WATER_CUT", source: "App assumption: shorter showers and fixing leaks" },
    { group: "Savings assumptions", key: "water_cut_max", label: "Water: going all the way", unit: "share (0–1)", path: "ASSUMPTIONS.WATER_CUT_MAX", source: "App assumption: efficient fittings and short showers" },
    { group: "Savings assumptions", key: "pet_cut", label: "Pets: realistic cut from lower-impact food", unit: "share (0–1)", path: "ASSUMPTIONS.PET_FOOD_CUT", source: "App assumption" },
    { group: "Savings assumptions", key: "pet_cut_max", label: "Pets: going all the way", unit: "share (0–1)", path: "ASSUMPTIONS.PET_FOOD_CUT_MAX", source: "App assumption: by-product or alternative-protein pet food" },
    { group: "UK average (for the comparison)", key: "uk_elec", label: "Household electricity", unit: "kWh a year", path: "UK_PROFILE.electricityKwh", source: "Ofgem typical domestic consumption values (2026 revision)", asOf: "2026-04", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_gas", label: "Household gas", unit: "kWh a year", path: "UK_PROFILE.gasKwh", source: "Ofgem typical domestic consumption values (2026 revision)", asOf: "2026-04", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_household", label: "People per household", unit: "people", path: "UK_PROFILE.household", source: "ONS mid-2024: 69.3m people, 28.6m households", asOf: "2025-06", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_water", label: "Water use", unit: "litres per person a day", path: "UK_PROFILE.waterLitres", source: "Consumer Council for Water (2023)", asOf: "2023-06", every: 24 },
    { group: "UK average (for the comparison)", key: "uk_flights", label: "Return flights", unit: "per person a year", path: "UK_PROFILE.flightsPerPerson", source: "ONS Travel trends 2024: 80.9m visits abroad by air ÷ 69.3m people", asOf: "2025-05", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_dogs", label: "Dogs", unit: "per person", path: "UK_PROFILE.dogsPerPerson", source: "UK Pet Food 2026: 15.5m dogs ÷ 69.3m people", asOf: "2026-03", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_cats", label: "Cats", unit: "per person", path: "UK_PROFILE.catsPerPerson", source: "UK Pet Food 2026: 13.1m cats ÷ 69.3m people", asOf: "2026-03", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_cars", label: "Cars", unit: "per person", path: "UK_PROFILE.carsPerPerson", source: "DfT Vehicle licensing statistics: 34.35m licensed cars (June 2025) ÷ 69.3m people. The comparison counts a share of making a medium petrol car.", asOf: "2025-09", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_driver_miles", label: "Miles driven", unit: "miles a year per person, as a car or van driver", path: "UK_PROFILE.driverMiles", source: "DfT National Travel Survey 2025, table NTS0303 (England): 2,758 miles per person as a car or van driver (2,932 in 2024). Averaged over everyone, including children and non-drivers. Driving beyond the commute counts as a medium petrol car.", asOf: "2026-09", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_commute", label: "Commute distance", unit: "km one way, per weekday", path: "UK_PROFILE.commuteKm", source: "DfT National Travel Survey 2024: 1,007 commuting miles a person, about 3/4 by car", asOf: "2025-08", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_chicken", label: "Chicken bought", unit: "g per person a week", path: "UK_PROFILE.chickenG", source: "Defra Family Food 2023/24", asOf: "2025-03", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_pork", label: "Pork, bacon, ham and sausages bought", unit: "g per person a week", path: "UK_PROFILE.porkG", source: "Defra Family Food 2023/24", asOf: "2025-03", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_fish", label: "Fish bought", unit: "g per person a week", path: "UK_PROFILE.fishG", source: "Defra Family Food 2023/24", asOf: "2025-03", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_beef", label: "Beef bought", unit: "g per person a week", path: "UK_PROFILE.beefG", source: "Defra Family Food 2023/24", asOf: "2025-03", every: 12 },
    { group: "UK average (for the comparison)", key: "uk_lamb", label: "Lamb bought", unit: "g per person a week", path: "UK_PROFILE.lambG", source: "Defra Family Food 2023/24", asOf: "2025-03", every: 12 },
    { group: "Comparisons", key: "dairy_milk", label: "Dairy milk", unit: "kg CO₂e per litre", path: "ASSUMPTIONS.DAIRY_MILK_KG", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Comparisons", key: "cheese", label: "Cheese", unit: "kg CO₂e per kg", path: "ASSUMPTIONS.CHEESE_KG", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Comparisons", key: "oat_milk", label: "Oat milk", unit: "kg CO₂e per litre", path: "ASSUMPTIONS.OAT_MILK_KG", source: PN2018, asOf: "2018-06", every: 96 },
    { group: "Comparisons", key: "example_savings", label: "Example savings in a bank (Greener switches page)", unit: "£", path: "ASSUMPTIONS.EXAMPLE_SAVINGS", source: "Illustration only: the bank comparison on Greener switches uses this amount" },
    { group: "Comparisons", key: "tree", label: "A mature tree absorbs", unit: "kg CO₂ a year", path: "ASSUMPTIONS.TREE_KG", source: "No source recorded yet" },
    { group: "Comparisons", key: "phone", label: "Making and charging a smartphone", unit: "kg CO₂e", path: "ASSUMPTIONS.PHONE_KG", source: "No source recorded yet" }
  );
  // When the built-in figures above were last checked.
  const FIGURES_BUILT_IN = "2026-10-22";

  const GOAL_HABIT_IDS = [
  "plant_recipes",
  "ev_next",
  "green_tariff",
  "led_bulbs",
  "low_flow",
  "fix_leaks",
  "rain_butt",
  "sustainable_food",
  "no_beef_food",
  "alt_protein",
  "oat_milk",
  "nutritional_yeast",
  "waste_audit",
  "check_bank",
  "switch_current",
  "move_savings",
  "pension_fund",
  "ask_provider"
];

  // Global warming, for Picture it's "what if everyone lived like you?".
  // A simple illustration, not a climate model:
  //  - observed: global mean temperature each year from 1850, in °C above
  //    the 1850–1900 average (Met Office HadCRUT5 analysis 5.0.2.0, annual,
  //    rebased from 1961–1990 by subtracting the 1850–1900 mean, -0.356).
  //  - from 2025 the line starts at the 20-year trend (about 1.43°C), not
  //    that year's own value, which is noisy.
  //  - current policies: about 2.7°C by 2100 (Climate Action Tracker,
  //    current policies and action). The emissions path is a simplified
  //    shape: about 57 Gt CO2e a year now (UNEP Emissions Gap Report 2024),
  //    flat to 2030 and easing after. Each year's warming blends today's
  //    measured rate into one proportional to that year's emissions over
  //    momentumYears, scaled so this path reaches 2.7°C; that comes to
  //    about 0.32°C per 1,000 Gt, near the IPCC's 0.45°C per 1,000 Gt CO2
  //    (AR6 WG1).
  //  - everyone like you: world emissions = people x your full footprint
  //    (survey, without money, plus assumed shopping and the shared public
  //    services share), on the same response. Population: UN World
  //    Population Prospects 2024, medium variant.
  const WARMING = {
    observedFrom: 1850,
    observed: [-0.06,0.12,0.13,0.09,0.06,0.06,0.04,-0.11,-0.03,0.08,-0.03,-0.07,-0.18,0.01,-0.11,0.02,0.02,-0.0,0.0,0.04,0.03,-0.01,0.03,0.02,-0.02,-0.02,-0.07,0.26,0.35,0.05,0.04,0.12,0.06,0.01,-0.14,-0.11,-0.06,-0.14,-0.02,0.11,-0.15,-0.04,-0.15,-0.14,-0.13,-0.09,0.07,0.1,-0.13,0.0,0.12,0.06,-0.08,-0.18,-0.24,-0.05,0.04,-0.15,-0.16,-0.18,-0.17,-0.18,-0.12,-0.11,0.09,0.16,-0.06,-0.19,-0.07,0.03,0.06,0.12,0.02,0.04,0.04,0.07,0.23,0.13,0.15,-0.04,0.18,0.25,0.21,0.03,0.18,0.15,0.19,0.34,0.34,0.32,0.43,0.39,0.36,0.36,0.5,0.4,0.24,0.27,0.23,0.21,0.13,0.3,0.37,0.43,0.24,0.16,0.09,0.32,0.34,0.31,0.24,0.34,0.29,0.32,0.05,0.15,0.21,0.24,0.19,0.33,0.27,0.15,0.26,0.41,0.18,0.25,0.14,0.46,0.36,0.45,0.55,0.61,0.39,0.58,0.4,0.41,0.45,0.6,0.64,0.54,0.72,0.7,0.48,0.52,0.59,0.73,0.63,0.78,0.93,0.68,0.69,0.85,0.9,0.9,0.82,0.96,0.93,0.95,0.82,0.95,1.04,0.89,0.93,0.98,1.03,1.18,1.29,1.2,1.12,1.25,1.28,1.12,1.16,1.46,1.54,1.55],
    startYear: 2025,
    // Warming has momentum (ocean heat, falling air pollution): each future
    // line starts at today's measured rate and hands over to its emissions-
    // driven rate over this many years, along a smooth S-curve.
    momentumYears: 20,
    currentPolicies2100: 2.7,
    emissionsNowGt: 57.1,
    currentPoliciesGt: [[2025, 57.1], [2030, 57], [2050, 50], [2075, 43], [2100, 37]],
    populationBn: [[2025, 8.23], [2030, 8.55], [2040, 9.12], [2050, 9.66], [2060, 10.0], [2070, 10.2], [2080, 10.29], [2090, 10.28], [2100, 10.18]],
    sources: "Met Office HadCRUT5; Climate Action Tracker (current policies); UNEP Emissions Gap Report 2024; UN World Population Prospects 2024; IPCC AR6 WG1",
  };

  // What a standard tariff and a renewable one cost, by region (monthly Direct
  // Debit, single-rate meter). Each list is [electricity p/kWh, electricity
  // p/day, gas p/kWh, gas p/day], including VAT (0% electricity, 5% gas).
  // Region numbers are NESO's (the carbon intensity API's regionid).
  //  - cap: Ofgem's price cap, the most a standard variable tariff can charge.
  //    Checked against Ofgem's annual levels for charge restriction period 17b.
  //  - green: Good Energy Standard, tariff information label dated 1 Jan 2027.
  // They change every quarter: after "to", the app stops showing prices until
  // this table is updated.
  const ENERGY_PRICES = {
    from: "2027-01-01", to: "2027-03-31", checked: "2026-12-23",
    green: { name: "Good Energy", tariff: "Good Energy Standard", url: "https://www.goodenergy.co.uk/tariff-information-labels/" },
    capUrl: "https://www.ofgem.gov.uk/information-consumers/energy-advice-households/get-energy-price-cap-standing-charges-and-unit-rates-region",
    typicalKwh: { electricity: 2700, gas: 11500 },
    regions: {
      1: { name: "North Scotland", cap: [32.4, 55.07, 10.86, 29.84], green: [31.62, 67.19, 10.94, 33.03] },
      2: { name: "South Scotland", cap: [32.57, 61.33, 10.86, 29.86], green: [32.58, 73.24, 10.94, 33.03] },
      3: { name: "North West England", cap: [32.85, 45.62, 10.85, 29.78], green: [32.47, 57.97, 11.01, 33.03] },
      4: { name: "North East England", cap: [31.69, 61.51, 10.92, 29.77], green: [32.41, 73.61, 11.06, 33.03] },
      5: { name: "Yorkshire", cap: [32.11, 61.59, 10.89, 29.73], green: [31.75, 73.67, 10.98, 33.03] },
      6: { name: "North Wales and Merseyside", cap: [34.44, 67.59, 10.9, 30.06], green: [33.84, 79.34, 11.09, 33.03] },
      7: { name: "South Wales", cap: [32.92, 55.35, 11.08, 29.94], green: [32.01, 67.44, 11.3, 33.03] },
      8: { name: "West Midlands", cap: [32.0, 57.16, 10.89, 29.68], green: [31.51, 69.33, 11.11, 33.03] },
      9: { name: "East Midlands", cap: [31.65, 51.38, 10.81, 29.37], green: [31.31, 63.81, 10.83, 33.03] },
      10: { name: "East England", cap: [33.05, 51.76, 10.9, 29.28], green: [32.25, 64.37, 10.95, 33.03] },
      11: { name: "South West England", cap: [32.86, 55.51, 11.11, 29.26], green: [33.02, 68.02, 11.36, 33.03] },
      12: { name: "South England", cap: [32.78, 47.74, 11.16, 29.1], green: [32.42, 60.46, 11.32, 33.03] },
      13: { name: "London", cap: [33.08, 42.88, 11.14, 30.19], green: [31.53, 54.99, 11.25, 33.03] },
      14: { name: "South East England", cap: [33.29, 52.25, 11.04, 29.21], green: [33.06, 64.9, 11.19, 33.03] }
    },
  };

  // Tariffs with cheaper hours for the whole home, for the "Cheap and clean
  // times" card. Hours are local time, or GMT all year where gmt is set (the
  // meter doesn't change with the clocks). Checked December 2026 against the
  // suppliers' own pages or Octopus's public price data. They're only a
  // starting point: people can correct them. "live" has a price each half hour.
  const CHEAP_TARIFFS = [
    { id: "agile", name: "Agile Octopus", live: "AGILE-24-10-01" },
    { id: "cosy", name: "Cosy Octopus", hours: [["04:00", "07:00"], ["13:00", "16:00"], ["22:00", "00:00"]] },
    { id: "iog", name: "Intelligent Octopus Go", hours: [["23:30", "05:30"]] },
    { id: "go", name: "Octopus Go", hours: [["00:30", "05:30"]] },
    { id: "eon", name: "E.ON Next Drive", hours: [["00:00", "06:00"]] },
    { id: "edf", name: "EDF GoElectric", hours: [["23:00", "06:00"]] },
    { id: "bg", name: "British Gas EV Power", hours: [["00:00", "05:00"]] },
    { id: "ge", name: "Good Energy EV Charge", hours: [["00:00", "05:00"]] },
    { id: "eco", name: "Ecotricity EcoFixed EV", gmt: true, hours: [["00:00", "05:00"]] },
    { id: "e7", name: "Economy 7", gmt: true, check: true, hours: [["00:00", "07:00"]] },
  ];

  // Keeping heat in. Costs and yearly savings: Energy Saving Trust, for a
  // typical gas-heated three-bed semi in Great Britain with none of it done
  // yet, at July 2026 fuel prices (checked December 2026).
  const HOME_FIXES = [
    { key: "draughts", name: "Stop the draughts", what: "Strips round doors and windows, and a brush on the letterbox.", cost: 250, costNote: "fitted, much less if you do it", save: 55, who: "Fine for renters" },
    { key: "loft", name: "Insulate the loft", what: "Up to a quarter of the heat leaves through a bare loft.", cost: 750, costNote: "fitted", save: 190, who: "Ask your landlord if you rent" },
    { key: "walls", name: "Fill the cavity walls", what: "About a third leaves through the walls. Most homes built after the 1920s have a gap to fill.", cost: 2200, costNote: "fitted", save: 200, who: "Ask your landlord if you rent" },
  ];
  // Heat out for each unit of electricity in: the middle result from 742 heat
  // pumps in British homes (Energy Systems Catapult, Electrification of Heat).
  // A gas boiler turns about 90% of its gas into heat.
  const HEAT_PUMP = { spf: 2.8, boiler: 0.9 };

  window.ECO_DATA = {
    CAR_TYPES, CAR_SIZES, KM_PER_MILE,
    DEFAULT_SURVEY, DAYS, WEEKS_PER_YEAR, UK_TYPICAL_SURVEY, UK_COMPARISON_KEYS, SHARED_FOOTPRINT, ASSUMED_SHOPPING,
    BUDGET_YEARLY, ELECTRICITY_FACTOR, GREEN_ELECTRICITY_FACTOR, GAS_FACTOR,
    FUN_COMPARISONS, EVERYDAY_COMPARISONS, WATER_FACTOR, DOG_YEARLY, CAT_YEARLY, HORSE_YEARLY, SMALL_PET_YEARLY, EAT_OUT_MULTIPLIER, PORTION,
    MEAT_PER_KG, DIETS, MEAL_OPTIONS, EAT_OUT_OPTIONS, FOOD_WASTE,
    COMMUTE_MODES, TRAVEL_MODES, CABINS, BANK_RATING_BANDS, WHICH_BANK_RATINGS, PENSION_CLIMATE_RANKING, CASS_URL, USEFUL_LINKS, FLIGHT_DOMESTIC_FACTOR, FLIGHT_LONG_HAUL_KM, FLIGHT_DISTANCE_UPLIFT, AIRPORTS, BANKS, PENSION_PROVIDERS,
    GREEN_PENSION_T_PER_MILLION, EXPLAINERS, FLIGHT_TIERS,
    DIET_EXPLAINERS, GOAL_HABIT_IDS, ASSUMPTIONS, INPUT_DEFS, FIGURES_BUILT_IN, UK_PROFILE, buildUkTypical, WARMING, ENERGY_PRICES, CHEAP_TARIFFS, HOME_FIXES, HEAT_PUMP,
  };
})();
