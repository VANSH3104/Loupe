import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  isCommercialAsset,
  listDownloadedStockRecords,
  recordDownloadedStockAsset,
  type StockMediaAsset,
} from "../stock-media";

describe("stock-media", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
  });

  it("filters out non-commercial NC and ND licenses when commercialOnly is true", () => {
    const cc0: StockMediaAsset = {
      id: "los:1",
      title: "Whoosh",
      category: "sound_effects",
      source: "lots_of_sounds",
      license: "CC0",
      commercialUse: true,
    };
    const nc: StockMediaAsset = {
      id: "fs:2",
      title: "Beat",
      category: "music",
      source: "freesound",
      license: "CC BY-NC 4.0",
      commercialUse: false,
    };
    const nd: StockMediaAsset = {
      id: "wm:3",
      title: "Photo",
      category: "images",
      source: "wikimedia_commons",
      license: "CC BY-ND 3.0",
    };

    expect(isCommercialAsset(cc0, true)).toBe(true);
    expect(isCommercialAsset(nc, true)).toBe(false);
    expect(isCommercialAsset(nd, true)).toBe(false);
    expect(isCommercialAsset(nc, false)).toBe(true);
  });

  it("tracks downloaded stock records without duplicates", () => {
    const asset: StockMediaAsset = {
      id: "ov:123",
      title: "Rain Ambience",
      category: "sound_effects",
      source: "openverse",
      license: "CC0",
      commercialUse: true,
    };
    recordDownloadedStockAsset(asset);
    recordDownloadedStockAsset(asset);
    const list = listDownloadedStockRecords();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe("ov:123");
  });
});
