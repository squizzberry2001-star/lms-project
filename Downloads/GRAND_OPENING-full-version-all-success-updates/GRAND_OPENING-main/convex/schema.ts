import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  stores: defineTable({
    storeId: v.string(),
    storeName: v.string(),
    storeKey: v.string(),
    audienceToken: v.string(),
    reportData: v.any(),
    updatedAt: v.string(),
  })
    .index("by_store_id", ["storeId"])
    .index("by_audience_token", ["audienceToken"])
    .index("by_updated_at", ["updatedAt"]),
});
