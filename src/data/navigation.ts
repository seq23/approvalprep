import productsData from "../../data/products/products.json";

// Product names are read from the catalogue, never typed, so the menu cannot name a kit differently.
const productName = (sku: string) => productsData.products.find((product) => product.sku === sku)!.name;
const kitSkus = [
  "letter-of-explanation",
  "income-employment-letter-kit",
  "credit-letter-kit",
  "rental-application-kit",
  "loan-prep-letter-kit",
  "business-funding-prep-kit",
  "life-admin-letter-kit",
  "complete-approvalprep-bundle"
];

export const primaryNav = [
  {
    title: "Products",
    links: kitSkus.map((sku) => [`/${sku}`, productName(sku)])
  },
  { title: "Letter Studio", href: "/letter-writing-studio" },
  { title: "Pricing", href: "/pricing" },
  {
    title: "Resources",
    links: [
      ["/resources", "Resource hub"],
      ["/blog", "Blog"],
      ["/questions", "Questions"],
      ["/methodology", "Methodology"],
      ["/glossary", "Glossary"],
      ["/privacy", "Privacy"],
      ["/disclaimer", "Disclaimer"],
      ["/contact", "Contact"]
    ]
  }
];

export const secondaryNav = [
  ["/credit-letter-kit", "DIY credit letters"],
  ["/letter-of-explanation", "Explain credit or income"],
  ["/apartment-application", "Get apartment-ready"],
  ["/income-employment-letter-kit", "Prepare job and income proof"],
  ["/loan-prep-letter-kit", "Get loan-ready"],
  ["/business-funding-prep-kit", "Prepare business funding"],
  ["/life-admin-letter-kit", "Fix life-admin paperwork"],
  ["/complete-approvalprep-bundle", "Full document library"]
];

export const navCta = { href: "/letter-writing-studio", label: "Draft free in the Letter Studio" };
