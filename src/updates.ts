// What's new: shown once in a pop-up the next time someone opens the game after an update.
// Add a new entry at the top before every push (ids go up by one).

export interface Update { id: number; date: string; title: string; lines: string[] }

export const UPDATES: Update[] = [
  {
    id: 8,
    date: '20 Dec',
    title: 'Roots',
    lines: [
      'Every field now has its own soil, and each spring you choose what it grows: grain for the most food, beans to feed the soil (grain grows better after them), turnips the frost can’t touch and the herd eats through winter, flax for cloth, or a fallow year to rest it. You’ll see each crop in the valley.',
      'Families grow specialities. At skill 3, and again as masters at skill 5, the head offers two ways to go: more of their own work, or something for the whole village. Trackers who guard as they hunt, ice fishers, soil keepers, healers who calm everyone…',
      'Every season now ends with a choice: a family on the road, the flood’s silt, a harvest feast, old thatch, the seed corn in a hungry winter. Each helps one thing and costs another. What it sets going shows under the signs.',
      'The farmers no longer ask to rest a field: fallow is a crop you choose.',
    ],
  },
  {
    id: 7,
    date: '20 Dec',
    title: 'Plan ahead',
    lines: [
      'The emergency buttons are gone. At the council you now set what everyone does when trouble comes: when the river floods, a blizzard blows, the woodpile runs low, animals or raiders come, a fire breaks out or the food runs out. While the season plays, the village does as you ruled.',
      'Tap anyone in a family to give them a job of their own for the season: guard the herd, the field or the stores, build, help another family, or rest. Guards keep wolves, boars and bears off, add to the defence against raiders, and watch for fire and rats.',
      'Rations: lean to make the stores last, hearty to cheer everyone up.',
      'With a herd, slaughter goats, sheep or oxen for meat, or rule that the herd is eaten if the food runs out.',
      'Sharing the longhouse fire to save wood no longer stops all work: families sleep there and still go out by day.',
    ],
  },
  {
    id: 6,
    date: '19 Dec',
    title: 'Sail and print',
    lines: [
      'With a harbour and a family of shipwrights, build ships (one a season). Each season, send them out with wares or cloth: coastal trade is safe, a far voyage pays more and may bring home a master craftsman, but storms take ships. None sail in winter.',
      'In a famine, call in a ship: food from the coast, for coin. It’s a new emergency order once there’s a harbour.',
      'Farholm, a sea nation, lives on the islands off the north-east. As friends they pay more for your coastal trade; as enemies their privateers hunt your far voyages.',
      'Roads along the river can be dug into canals. A town on a canal sends more and is more loyal; land on one yields more.',
      'The bank lends at half the interest, and has a bigger loan on offer.',
      'The college takes six more youths, for three years. A smith’s child who goes there may come back an engineer, the craft that opens the Steam age.',
      'Printers make the elders’ signs surer, bring more settlers and help youths come back from learning with ideas.',
    ],
  },
  {
    id: 5,
    date: '19 Dec',
    title: 'Capital and nation',
    lines: [
      'A town now has a chief, chosen by the council from the heads of the families. Their nature shapes the town; when they grow old, choose again.',
      'A village that has been your friend for two years may ask to join you. Joined towns send what they work at every season. Keep them loyal with a fair tax, a road and help in hard times, or they break away.',
      'From the Iron age, build roads to your towns, to friendly villages and to free land. A road to land nobody holds claims it.',
      'From the Bronze age, envoys can agree trade deals with the rivals: a fixed price for a year. From the Iron age, also peace pacts that stop them taking land.',
      'A rival that stays hostile for a year sends an ultimatum. Pay, give up land or offer a marriage; stand firm and a war is settled in one report at the season’s end. People die in a war, but never children.',
      'The Kingdoms age brings the Old Crown to the south, who prize a marriage above any gift, and the library, which teaches more youths, faster.',
      'With a great hall, a joined town and 400 people across the nation, River Bend becomes a capital and can make two decrees at a time. Each pleases one group and annoys another.',
      'The region map becomes the nation map once a town has joined, with roads and your towns’ flags.',
    ],
  },
  {
    id: 4,
    date: '19 Dec',
    title: 'Town and neighbours',
    lines: [
      'Once River Bend is a town, the share becomes a tax. Set it on the new town panel in the council: more coin, but families feel it.',
      'Families now act in groups (farmers, merchants, guards and elders). Each asks for something now and then; refuse a group too often and it makes trouble for a season.',
      'With a market, market day comes each season: buy and sell food, wood, stone, ore, tools, cloth and wares in lots. Prices change with the season.',
      'The river traders lend coin. Pay it back on time, or they take goods instead.',
      'The scouts have found the neighbours: Thornford across the river, Saltmouth at the river mouth from the Bronze age, and the Crag clans in the hills from the Iron age.',
      'Open the region map to send envoys: gifts, fair trade, festival invitations and marriages win over the four free villages. Villages that look to River Bend send gifts every spring and autumn.',
      'Send a family out to hold free land (the meadow, the east forest, the quarry, the salt flats or the iron hills) before a rival takes it.',
      'Settlers go wherever life looks best, and unhappy families may go over to a rival.',
    ],
  },
  {
    id: 3,
    date: '19 Dec',
    title: 'Village life',
    lines: [
      'Once River Bend is a village, people want a festival now and then, a mix of foods, and a rest after seasons of hard work. The council will ask.',
      'The soil tires with every harvest. Rest a field for a year, and keep animals to manure it; the soil shows beside your goods.',
      'Fever can spread through crowded homes, worst in summer and without a well. Herbalists and healers save lives.',
      'Fire can catch in a dry summer. Call “All hands to the fire” to save a burning building; wells help put fires out, and stone doesn’t burn. A building that burns down can be rebuilt for half the cost.',
      'Raiders come for a rich village. The scouts warn you a season ahead: pay them off, ring the bell, or send the hunters to meet them on the path. Hunters, wardens and dogs keep them away, and a band paid off often enough may even ask to settle.',
      'Send a bright young person to the shrine school: they come back three years later, the family is more skilled, and they may bring a new idea.',
      'The harvest festival now shows, with the whole village dancing round the fire.',
      'On phones, the news no longer covers the order buttons.',
    ],
  },
  {
    id: 2,
    date: '19 Dec',
    title: 'Families for real',
    lines: [
      'Marriages between two crafts can found something new: tanners, smokers, herders, carpenters, boatwrights and herbalists. Open the craft book to see what each pairing might lead to.',
      'Suggest a match once a season, and see which new craft it could bring.',
      'Heads step down in old age, and you can sway who takes over. The heir’s nature becomes the family’s.',
      'Steady work makes masters, and a master may work out something new.',
      'From the hamlet stage, food spoils outside store pits and granaries, and wolves, bears and boars come near. Hunters and dogs keep them off; send the hunters to drive them away.',
      'Herds of goats and sheep, pens to keep them safe, and warm clothes for winter.',
      'The Plough age: ploughs double the fields, and cottages, granaries, wells, kilns, mines, flood banks and the shrine can be built. Raise the banks when the river floods.',
      'New fields give a smaller first harvest on freshly broken ground, then the full yield. Fewer babies come in lean times.',
      'If the last woodcutters go, the council asks another family to take up the axe.',
      'Young children are always safe: nobody under twelve dies, and children left alone are taken in by another family.',
      'Herds, dogs, hens and wild animals now show in the valley, and the villagers dress for each new age.',
      'The village eldest gives a short tip the first time each new idea comes up.',
    ],
  },
  { id: 1, date: '19 Dec', title: 'The first year', lines: ['River Bend opens: plan each season at the council, watch it play out, and get the camp through its first winter.'] },
];
