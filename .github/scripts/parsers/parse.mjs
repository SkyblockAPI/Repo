import fs from "fs";
import {decode as decodeLegacy} from "../utils/snbt_legacy.mjs";
import {decode as decodeModern} from "../utils/snbt_modern.mjs";
import {clone} from "./copier.mjs";
import {Mc1215} from "./1_21_5/1215.mjs";
import {fetchCollections} from "../utils/collection.mjs";
import {sendAnnotations, warnSnbt} from "../utils/logger.mjs";
import {Mc264} from "./26_4/264.mjs";

const specialItems = JSON.parse(fs.readFileSync(".github/scripts/data/special_items.json", "utf-8"));
const itemOverlayIndex = buildItemOverlayIndex();

const isEntity = (file) => {
    if (file === "ISLAND_NPC.json") return false;
    if (file.startsWith("PET_SKIN_")) return false;
    if (file.endsWith("_NPC.json")) return true;
    if (file.endsWith("_MONSTER.json")) return true;
    if (file.endsWith("_MINIBOSS.json")) return true;
    if (file.endsWith("_BOSS.json")) return true;
    if (file.endsWith("_SC.json")) return true;
    if (file.endsWith("_ANIMAL.json")) return true;
    if (file.endsWith("_CREATURE.json")) return true;
    if (file == "TIMESTALK_CLONE") return true; // TODO: remove hardcoding
    return false;
}

async function run() {
    await fetchCollections()

    const post = []

    for (let file of fs.readdirSync("neu/items")) {
        if (!file.endsWith(".json")) {
            console.error("[WARN] (Parse) Skipping non-json file found in items directory: " + file);
            continue;
        }
        const itemId = file.slice(0, -".json".length);
        const data = JSON.parse(fs.readFileSync(`./neu/items/${file}`, "utf-8"));
        data.nbt = decodeLegacy(data.nbttag);
        const itemOverlay = itemOverlayIndex.get(itemId);
        if (itemOverlay) {
            try {
                data.itemOverlay = decodeModern(fs.readFileSync(itemOverlay.path, "utf-8"));
            } catch (error) {
                throw new Error(`Failed to parse item overlay ${itemOverlay.path}: ${error.message}`, {cause: error});
            }
        } else {
            warnSnbt(itemId);
        }

        const attributes = data.nbt.ExtraAttributes;

        if (specialItems.items.includes(data.internalname)) continue;
        if (specialItems.items.includes(attributes?.id)) continue;

        post.push(() => {
            Mc1215.recipes.parse(data);
            Mc264.recipes.parse(data);
        })

        if (isEntity(file)) {
            post.push(async () => {
                Mc1215.mobs.parseMob(data);
                Mc264.mobs.parseMob(data);
            })
        } else {
            if (attributes.hasOwnProperty("attributes") && data.internalname.startsWith("ATTRIBUTE_SHARD_")) {
                Mc1215.attributes.parseAttribute(data);
                Mc264.attributes.parseAttribute(data);
            } else if (attributes.hasOwnProperty("runes")) {
                Mc1215.runes.parseRune(data);
                Mc264.runes.parseRune(data);
            } else if (attributes.hasOwnProperty("petInfo")) {
                data.pet = JSON.parse(attributes.petInfo);
                Mc1215.pets.parsePet(data);
                Mc264.pets.parsePet(data);
            } else if (data.displayname.match(/§.Enchanted Book/) && data.itemid === "minecraft:enchanted_book" && attributes.enchantments) {
                Mc1215.enchantments.parseEnchantments(data);
                Mc264.enchantments.parseEnchantments(data);
            } else if (isPotion(data)) {
                Mc1215.potions.parsePotions(data);
                Mc264.potions.parsePotions(data);
            } else if (data.internalname.includes(";")) {
                //console.log(file + " is a variant");
            } else {
                Mc1215.items.parseItem(data);
                Mc264.items.parseItem(data);
            }
        }
    }

    post.forEach((recipe) => recipe())

    fs.writeFileSync("cloudflare/shas.json", JSON.stringify({
        "1_21_5": Mc1215.shas(),
        "26_4": Mc264.shas(),
        ...clone(),
    }, null, 4));

    sendAnnotations()
}

function isPotion(data) {
    let id = data.internalname
    if (id === "WATER_BOTTLE") return true
    let attributes = data.nbt.ExtraAttributes

    if (!attributes) return false

    let potion = attributes.potion
    let potionLevel = attributes.potion_level || 0
    let potionName = attributes.potion_name?.replace(" ", "_")
    let potionType = attributes.potion_type

    if (!id.startsWith("POTION_")) return false

    if (potionName && potionName !== "") {
        return id === ("POTION_" + potionName.toUpperCase() + ";" + potionLevel)
    }

    if (potion && potion !== "") {
        return id === ("POTION_" + potion.toUpperCase() + ";" + potionLevel)
    }

    if (potionType && potionType !== "") {
        return id === ("POTION_" + potionType.toUpperCase())
    }

    return false
}

function buildItemOverlayIndex() {
    const result = new Map();
    const overlayRoot = "neu/itemsOverlay";
    if (!fs.existsSync(overlayRoot)) return result;

    for (const dataVersionEntry of fs.readdirSync(overlayRoot, {withFileTypes: true})) {
        if (!dataVersionEntry.isDirectory()) continue;

        const dataVersion = Number(dataVersionEntry.name);
        if (!Number.isInteger(dataVersion)) {
            console.warn(`[WARN] (Parse) Skipping non-numeric itemsOverlay data version: ${dataVersionEntry.name}`);
            continue;
        }

        const dataVersionPath = `${overlayRoot}/${dataVersionEntry.name}`;
        for (const overlayEntry of fs.readdirSync(dataVersionPath, {withFileTypes: true})) {
            if (!overlayEntry.isFile() || !overlayEntry.name.endsWith(".snbt")) continue;

            const itemId = overlayEntry.name.slice(0, -".snbt".length);
            const existing = result.get(itemId);
            if (!existing || dataVersion > existing.dataVersion) {
                result.set(itemId, {
                    dataVersion,
                    path: `${dataVersionPath}/${overlayEntry.name}`,
                });
            }
        }
    }

    return result;
}

await run();
