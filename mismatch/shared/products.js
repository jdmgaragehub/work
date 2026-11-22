/* Mismatch product catalog — shared by the website and the order system.
 * Edit prices here before the stall. All money is in PKR (Rs).
 *   price = selling price, cost = what one piece cost us, stock = opening stock.
 * The order system copies this list on first run; after that, edit products inside the order system.
 * Paths in `image` / `video` are relative to the mismatch/ folder.
 */
window.MISMATCH_CATEGORIES = [
  { id: "tumblers",   name: "Tumblers",   emoji: "🥤", tagline: "Glass sippers for every little mood" },
  { id: "keychains",  name: "Keychains",  emoji: "🔑", tagline: "Tiny cuties for your keys" },
  { id: "bag-charms", name: "Bag Charms", emoji: "🎀", tagline: "Hand-beaded charms that bloom" },
  { id: "stickers",   name: "Stickers",   emoji: "💖", tagline: "Stick a little cute everywhere" }
];

window.MISMATCH_PRODUCTS = [
  // ---------- Tumblers ----------
  { id: "tm-classic",  category: "tumblers", name: "Classic Handle Tumbler", price: 1500, cost: 850, stock: 12,
    desc: "Tall glass mug with a bamboo lid, handle and glass straw.", tags: ["bestseller"],
    image: "assets/posters/seven-sippers.jpg", video: "assets/videos/seven-sippers.mp4" },
  { id: "tm-bubble",   category: "tumblers", name: "Bubble Tumbler", price: 1400, cost: 800, stock: 12,
    desc: "Bubbly ribbed glass that makes every sip look cute.", tags: ["new"],
    image: "assets/posters/everyday-favourite.jpg", video: "assets/videos/everyday-favourite.mp4" },
  { id: "tm-wave",     category: "tumblers", name: "Wave Tumbler", price: 1400, cost: 800, stock: 10,
    desc: "Wavy glass sipper with a bamboo lid and straw.", tags: [],
    image: "assets/posters/cute-tumblers.jpg", video: "assets/videos/cute-tumblers.mp4" },
  { id: "tm-amber",    category: "tumblers", name: "Amber Glass Sipper", price: 1300, cost: 720, stock: 10,
    desc: "Warm amber glass for iced coffee mornings.", tags: [],
    image: "assets/posters/matching-tumblers.jpg", video: "assets/videos/matching-tumblers.mp4" },
  { id: "tm-monday",   category: "tumblers", name: "Monday Smoky Mug", price: 1600, cost: 900, stock: 8,
    desc: "Smoky tinted glass mug — 7 days, 7 moods.", tags: ["limited"],
    image: "assets/posters/november-sips.jpg", video: "assets/videos/november-sips.mp4" },
  { id: "tm-bow",      category: "tumblers", name: "Pink Bow Glass Can", price: 1200, cost: 650, stock: 15,
    desc: "Glass can printed with tiny pink bows.", tags: ["bestseller"],
    image: "assets/posters/new-sipper.jpg", video: "assets/videos/new-sipper.mp4" },

  // ---------- Keychains ----------
  { id: "kc-teddy",    category: "keychains", name: "Teddy Bear Keychain", price: 450, cost: 220, stock: 20,
    desc: "Fuzzy brown teddy on a gold clasp.", tags: ["bestseller"],
    image: "assets/posters/bag-charms-cart.jpg", video: "assets/videos/bag-charms-cart.mp4" },
  { id: "kc-pompom",   category: "keychains", name: "Pink Pom-Pom Keychain", price: 400, cost: 190, stock: 20,
    desc: "Soft fluffy pink pom-pom.", tags: [],
    image: "assets/posters/bag-charms-cart.jpg", video: "assets/videos/bag-charms-cart.mp4" },
  { id: "kc-cherry",   category: "keychains", name: "Cherry Keychain", price: 350, cost: 160, stock: 20,
    desc: "Glossy cherry pair on a gold chain.", tags: ["new"],
    image: "assets/posters/tiny-charms.jpg", video: "assets/videos/tiny-charms.mp4" },
  { id: "kc-heartbow", category: "keychains", name: "Heart & Bow Keychain", price: 400, cost: 180, stock: 20,
    desc: "Pink bow with a gold heart drop.", tags: [],
    image: "assets/img/stall-banner.jpg", video: "assets/videos/tiny-charms.mp4" },

  // ---------- Bag Charms ----------
  { id: "bc-palm",     category: "bag-charms", name: "Palm Tree Beaded Charm", price: 850, cost: 400, stock: 10,
    desc: "Hand-beaded pink palm with a sunny trunk.", tags: ["bestseller"],
    image: "assets/img/palm-charm.png", video: "assets/videos/bag-accessory.mp4" },
  { id: "bc-bloom",    category: "bag-charms", name: "Bloom Beaded Charm", price: 850, cost: 400, stock: 10,
    desc: "A little bloom to make your bag extra pretty.", tags: ["limited"],
    image: "assets/img/flower-charm.png", video: "assets/videos/bloom-bag-charm.mp4" },
  { id: "bc-butterfly",category: "bag-charms", name: "Butterfly Beaded Charm", price: 900, cost: 430, stock: 8,
    desc: "Sparkly pink butterfly, bead by bead.", tags: ["new"],
    image: "assets/posters/tiny-charms.jpg", video: "assets/videos/tiny-charms.mp4" },
  { id: "bc-flower",   category: "bag-charms", name: "Pink Flower Beaded Charm", price: 800, cost: 380, stock: 10,
    desc: "Pink petal charm on a soft cord loop.", tags: [],
    image: "assets/posters/bag-charms-cart.jpg", video: "assets/videos/bag-charms-cart.mp4" },

  // ---------- Stickers ----------
  { id: "st-girl",     category: "stickers", name: "Mismatch Girl Sticker", price: 100, cost: 30, stock: 50,
    desc: "Our winking matcha girl, die-cut.", tags: ["bestseller"],
    image: "assets/img/logo.jpg", video: "" },
  { id: "st-bows",     category: "stickers", name: "Pink Bow Sticker Pack", price: 150, cost: 50, stock: 40,
    desc: "Pack of coquette bow stickers.", tags: [],
    image: "", video: "" },
  { id: "st-duck",     category: "stickers", name: "Happy Duck Sticker", price: 80, cost: 25, stock: 50,
    desc: "The dancing duck from our reels.", tags: ["new"],
    image: "assets/posters/happy-tears.jpg", video: "assets/videos/happy-tears.mp4" },
  { id: "st-sips",     category: "stickers", name: "Sip Sip Hooray Sticker", price: 100, cost: 30, stock: 40,
    desc: "Tumbler-lover sticker for laptops and bottles.", tags: [],
    image: "", video: "" }
];

window.MISMATCH_STORE = {
  name: "Mismatch",
  tagline: "Mix it. Match it. Own it.",
  slogan: "Little Things. Lovely Gifts.",
  instagram: "https://www.instagram.com/mismatch.store/",
  handle: "@mismatch.store",
  currency: "Rs",
  event: "SZABIST Hyderabad · Activity Area, 8th Floor · Monday, 23rd November"
};
