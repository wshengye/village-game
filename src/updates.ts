// What's new: shown once in a pop-up the next time someone opens the game after an update.
// Add a new entry at the top before every push (ids go up by one).

export interface Update { id: number; date: string; title: string; lines: string[] }

export const UPDATES: Update[] = [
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
