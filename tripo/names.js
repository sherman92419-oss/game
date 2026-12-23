// Random default names: one word from each list, such as SoggyWaffle. Every word has
// at most 6 letters, so any pair fits the 12 characters allowed in a name.
export const FIRST = `Angry Bouncy Brave Bubbly Chunky Clumsy Cosmic Crispy Dizzy Dusty Fancy Fluffy Frozen Funky Fuzzy
Giant Goofy Greasy Grumpy Hangry Jazzy Jolly Lazy Lumpy Mighty Mushy Noisy Pickly Polite Puffy Quirky Rusty Salty
Sassy Sleepy Sneaky Soggy Spicy Sticky Stinky Tiny Toasty Turbo Wacky Wiggly Wobbly Wonky Zesty`.split(/\s+/);
export const SECOND = `Badger Bagel Banana Burger Cactus Carrot Cheese Donkey Donut Goblin Goose Gravy
Kebab Llama Mango Moose Muffin Napkin Noodle Nugget Onion Otter Panda Papaya Pebble Pickle Pigeon Potato
Puffin Radish Sock Spoon Taco Teapot Toast Toilet Tofu Turnip Waffle Walrus Wizard Yak Yeti Yogurt`.split(/\s+/);
const pick = list => list[Math.floor(Math.random() * list.length)];
export function randomName(not) {
  let name;
  do name = pick(FIRST) + pick(SECOND); while (name === not);
  return name;
}
