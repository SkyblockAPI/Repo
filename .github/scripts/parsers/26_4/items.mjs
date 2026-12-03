import fs from "fs";
import {getOverlay} from "./id_overlays.mjs";
import {warnDuplicateId} from "../../utils/logger.mjs";

const itemsFile = [];
const itemOverlaysFile = [];

const converter = JSON.parse(fs.readFileSync(".github/scripts/data/1_8_9_to_1_21_1.json", "utf-8"));
const specialItems = JSON.parse(fs.readFileSync(".github/scripts/data/special_items.json", "utf-8"));
const customDataExclusionList = JSON.parse(fs.readFileSync(".github/scripts/data/custom_data_exclusion_list.json", "utf-8"));

const lookup = converter.lookup;
const ignoreDamage = converter.ignore_damage;

export const cleanObject = (obj) => {
    const cleaned = {};
    for (const key in obj) {
        if (obj[key] !== undefined) {
            cleaned[key] = obj[key];
        }
    }
    return cleaned;
};

export const getItemId = (id, damage) => {
    const newId = lookup[`${id}${ignoreDamage.includes(id) || damage === 0 ? "" : `:${damage}`}`];

    if (newId === undefined) {
        if (Object.values(lookup).includes(id)) {
            return id;
        }
        if (damage === 0) {
            return id
        } else {
            throw new Error(`Unknown item: ${id}:${damage}`);
        }
    }
    return newId;
}

const applyItemOverlay = (itemStack, itemOverlay) => {
    if (!itemOverlay) return itemStack;

    if (typeof itemOverlay.id === "string") {
        itemStack.id = itemOverlay.id;
    }

    if (itemOverlay.components && typeof itemOverlay.components === "object" && !Array.isArray(itemOverlay.components)) {
        for (const [key, value] of Object.entries(itemOverlay.components)) {
            itemStack.components[key] = value;
        }
    }

    return itemStack;
}

export const buildItemStack = (item) => {
    if (specialItems.items.includes(item.internalname)) return undefined;

    const isUnbreakable = item.nbt?.Unbreakable === true || item.nbt?.Unbreakable === 1;
    const isGlowing = item.nbt?.ench !== undefined;
    const itemId = getItemId(item.itemid, item.damage);

    if (!item.nbt.ExtraAttributes.hasOwnProperty("id")) {
        console.warn(`Found Item without SkyBlockId, skipping: id: ${itemId}, name: ${item.displayname}`);
        return undefined;
    }

    const itemStack = applyItemOverlay({
        id: itemId,
        components: {
            "minecraft:custom_data": item.nbt.ExtraAttributes ?? {},
            "minecraft:unbreakable": isUnbreakable ? {} : undefined,
            "minecraft:enchantment_glint_override": isGlowing ? true : undefined,
            "minecraft:custom_name": {text: item.displayname},
            "minecraft:lore": item.lore.map(line => ({text: line})),
            "minecraft:profile": item.nbt.SkullOwner ? {
                properties: [
                    {
                        name: "textures",
                        value: item.nbt.SkullOwner.Properties.textures[0].Value,
                    }
                ]
            } : undefined,
            "minecraft:dyed_color": item.nbt?.display?.color ?? undefined,
        }
    }, item.itemOverlay);

    delete itemStack.components["minecraft:entity_data"];
    delete itemStack.components["minecraft:jukebox_playable"];
    delete itemStack.components["minecraft:map_id"];

    itemStack.components["minecraft:tooltip_display"].split_lines = false;

    for (const [key, value] of Object.entries(itemStack.components ?? {})) {
        if (value == null) continue;
        switch (key) {
            case "minecraft:tooltip_display":
                for (const [display, displayValue] of Object.entries(value)) {
                    if (display === "hidden_components") {
                        value["hidden_components"] = displayValue.sort()
                    }
                }
                break;
            case "minecraft:profile":
                delete value.name;
                delete value.id;
                for (const property of value.properties) {
                    if (property.name === "textures") {
                        delete property.signature;
                    }
                }
                break;
            case "minecraft:custom_data":
                if (
                    item.internalname.startsWith("CAKE_HAT") ||
                    item.internalname.startsWith("PARTY_HAT") ||
                    item.internalname.startsWith("BALLOON_HAT") ||
                    item.internalname.startsWith("ABICASE") ||
                    item.internalname.startsWith("FACTION_RABBIT")
                ) {
                    value.id = item.nbt.ExtraAttributes.id;
                }
                value.id = value.id.replace(/-(\d+)$/, ':$1')
                for (const [k, _] of Object.entries(value)) {
                    if (customDataExclusionList.keys.includes(k)) delete value[k];
                }
                break;
            case "minecraft:attribute_modifiers":
                if (!(value?.length > 0)) delete itemStack.components[key];
                break;
        }
    }

    return itemStack;
};

export const Items = {
    /** @param item {Item} */
    parseItem: (item) => {
        const itemStack = buildItemStack(item);
        if (!itemStack) return;

        const skyblockId = itemStack.components["minecraft:custom_data"]?.id;
        if (skyblockId && itemsFile.some(existing => existing.components["minecraft:custom_data"]?.id === skyblockId)) {
            warnDuplicateId("Items", skyblockId);
        }

        itemsFile.push(itemStack);

        const overlayProps = getOverlay(item);
        if (overlayProps) {
            itemOverlaysFile.push({
                type: "item",
                id: itemStack.components["minecraft:custom_data"].id,
                ...overlayProps,
            });
        }
    },
    writeItems: (path) => {
        fs.writeFileSync(`cloudflare/${path}/items.min.json`, JSON.stringify(itemsFile));
        fs.writeFileSync(`data/${path}/items.json`, JSON.stringify(itemsFile, null, 2));

        return {items: JSON.stringify(itemsFile), itemOverlays: itemOverlaysFile};
    }
}
