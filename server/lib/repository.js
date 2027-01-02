import { MongoClient } from "mongodb";
import {
  ensureIndexes,
  integrityIndexes,
  queryIndexes,
} from "./database-indexes.js";
const copy = (x) => structuredClone(x);

export async function makeRepository({ demo, uri, dbName }) {
  if (demo) {
    const stores = {
      products: new Map(),
      orders: new Map(),
      customers: new Map(),
      email_verifications: new Map(),
      categories: new Map(),
      settings: new Map(),
      addresses: new Map(),
      counters: new Map(),
    };
    return {
      async nextSequence(name) {
        const n = (stores.counters.get(name) || 0) + 1;
        stores.counters.set(name, n);
        return 1000 + n;
      },
      async findCategoryBySlug(slug) {
        const v = [...stores.categories.values()].find((c) => c.slug === slug);
        return v ? copy(v) : null;
      },
      async findOrderByRequestId(requestId) {
        const v = [...stores.orders.values()].find(
          (o) => o.requestId === requestId,
        );
        return v ? copy(v) : null;
      },
      async findCustomerByEmail(email) {
        const v = [...stores.customers.values()].find((c) => c.email === email);
        return v ? copy(v) : null;
      },
      async hasProductsInCategory(id) {
        return [...stores.products.values()].some((p) => p.category === id);
      },
      async listAddressesByCustomer(id) {
        return [...stores.addresses.values()]
          .filter((a) => a.customerId === id)
          .sort(
            (a, b) =>
              Number(!!b.isDefault) - Number(!!a.isDefault) ||
              b.updatedAt.localeCompare(a.updatedAt) ||
              b._id.localeCompare(a._id),
          )
          .map(copy);
      },
      async findAddressByFingerprint(customerId, fingerprint) {
        const v = [...stores.addresses.values()].find(
          (a) => a.customerId === customerId && a.fingerprint === fingerprint,
        );
        return v ? copy(v) : null;
      },
      async clearDefaultAddress(customerId, exceptId) {
        for (const [k, v] of stores.addresses.entries()) {
          if (v.customerId === customerId && v._id !== exceptId && v.isDefault)
            stores.addresses.set(k, {
              ...v,
              isDefault: false,
              version: v.version + 1,
            });
        }
      },
      async remove(name, id, version) {
        const v = stores[name].get(id);
        return !!v && v.version === version && stores[name].delete(id);
      },
      async markEmailVerified(id, passwordHash, verifiedAt) {
        const c = stores.customers.get(id);
        if (!c || c.passwordHash !== passwordHash) return null;
        const next = { ...c, emailVerifiedAt: c.emailVerifiedAt || verifiedAt };
        stores.customers.set(id, next);
        return copy(next);
      },
      async setCustomerPassword(id, passwordHash) {
        const c = stores.customers.get(id);
        if (!c) return null;
        const next = { ...c, passwordHash };
        stores.customers.set(id, next);
        return copy(next);
      },
      async updateCustomerGoogleProfile(id, fields) {
        const c = stores.customers.get(id);
        if (!c) return null;
        const next = {
          ...c,
          ...fields,
          emailVerifiedAt: c.emailVerifiedAt || fields.emailVerifiedAt,
        };
        stores.customers.set(id, next);
        return copy(next);
      },
      async list(name) {
        return [...stores[name].values()].map(copy);
      },
      async listOrdersByCustomer(id, skip, limit) {
        return [...stores.orders.values()]
          .filter((o) => o.customerId === id)
          .sort(
            (a, b) =>
              b.createdAt.localeCompare(a.createdAt) ||
              b._id.localeCompare(a._id),
          )
          .slice(skip, skip + limit)
          .map(copy);
      },
      async listAdminOrders({ status, cursor, limit }) {
        let list = [...stores.orders.values()].sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) ||
            b._id.localeCompare(a._id),
        );
        if (status) list = list.filter((o) => o.status === status);
        if (cursor) {
          const [cAt, cId] = cursor.split("|");
          if (cAt && cId)
            list = list.filter(
              (o) => o.createdAt < cAt || (o.createdAt === cAt && o._id < cId),
            );
        }
        return (limit ? list.slice(0, limit) : list).map(copy);
      },
      async listPublicProducts({ categoryIds, cursor, limit }) {
        let list = [...stores.products.values()]
          .filter((p) => p.active && categoryIds.includes(p.category))
          .sort(
            (a, b) =>
              b.createdAt.localeCompare(a.createdAt) ||
              b._id.localeCompare(a._id),
          );
        if (cursor) {
          const [cAt, cId] = cursor.split("|");
          if (cAt && cId)
            list = list.filter(
              (p) => p.createdAt < cAt || (p.createdAt === cAt && p._id < cId),
            );
        }
        return (limit ? list.slice(0, limit) : list).map(copy);
      },
      async listAdminProducts({ cursor, limit }) {
        let list = [...stores.products.values()].sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) ||
            b._id.localeCompare(a._id),
        );
        if (cursor) {
          const [cAt, cId] = cursor.split("|");
          if (cAt && cId)
            list = list.filter(
              (p) => p.createdAt < cAt || (p.createdAt === cAt && p._id < cId),
            );
        }
        return (limit ? list.slice(0, limit) : list).map(copy);
      },
      async get(name, id) {
        const v = stores[name].get(id);
        return v ? copy(v) : null;
      },
      async insert(name, value) {
        if (stores[name].has(value._id))
          throw Object.assign(Error("Duplicate"), { code: 11000 });
        stores[name].set(value._id, copy(value));
        return copy(value);
      },
      async update(name, id, version, fields) {
        const v = stores[name].get(id);
        if (!v || v.version !== version) return null;
        const next = { ...v, ...copy(fields), version: version + 1 };
        stores[name].set(id, next);
        return copy(next);
      },
      async health() {
        return true;
      },
      async close() {},
    };
  }
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 20000,
  });
  const db = client.db(dbName);
  try {
    console.log("[startup] Connecting to database");
    await client.connect();
    await db.command({ ping: 1 }, { signal: AbortSignal.timeout(5000) });
    console.log("[startup] Database connected; checking integrity indexes");
    await ensureIndexes(db, integrityIndexes);
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
  return {
    async nextSequence(name) {
      const r = await db
        .collection("counters")
        .findOneAndUpdate(
          { _id: name },
          { $inc: { seq: 1 } },
          { upsert: true, returnDocument: "after" },
        );
      return 1000 + (r?.seq || 1);
    },
    async findCategoryBySlug(slug) {
      return db.collection("categories").findOne({ slug });
    },
    async findOrderByRequestId(requestId) {
      return db.collection("orders").findOne({ requestId });
    },
    async findCustomerByEmail(email) {
      return db.collection("customers").findOne({ email });
    },
    async hasProductsInCategory(id) {
      return !!(await db.collection("products").findOne({ category: id }));
    },
    async listAddressesByCustomer(id) {
      return db
        .collection("addresses")
        .find({ customerId: id })
        .sort({ isDefault: -1, updatedAt: -1, _id: -1 })
        .toArray();
    },
    async findAddressByFingerprint(customerId, fingerprint) {
      return db.collection("addresses").findOne({ customerId, fingerprint });
    },
    async clearDefaultAddress(customerId, exceptId) {
      await db
        .collection("addresses")
        .updateMany(
          { customerId, _id: { $ne: exceptId }, isDefault: true },
          { $set: { isDefault: false }, $inc: { version: 1 } },
        );
    },
    async remove(name, id, version) {
      return (
        (await db.collection(name).deleteOne({ _id: id, version }))
          .deletedCount === 1
      );
    },
    async markEmailVerified(id, passwordHash, verifiedAt) {
      const customers = db.collection("customers");
      await customers.updateOne(
        { _id: id, passwordHash, emailVerifiedAt: null },
        { $set: { emailVerifiedAt: verifiedAt } },
      );
      return customers.findOne({ _id: id, passwordHash });
    },
    async setCustomerPassword(id, passwordHash) {
      const customers = db.collection("customers");
      await customers.updateOne({ _id: id }, { $set: { passwordHash } });
      return customers.findOne({ _id: id });
    },
    async updateCustomerGoogleProfile(id, fields) {
      const customers = db.collection("customers");
      const { emailVerifiedAt, ...rest } = fields;
      await customers.updateOne({ _id: id }, { $set: rest });
      if (emailVerifiedAt)
        await customers.updateOne(
          { _id: id, emailVerifiedAt: null },
          { $set: { emailVerifiedAt } },
        );
      return customers.findOne({ _id: id });
    },
    async list(name) {
      return db.collection(name).find({}).limit(5000).toArray();
    },
    async listOrdersByCustomer(id, skip, limit) {
      return db
        .collection("orders")
        .find({ customerId: id })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .toArray();
    },
    async listAdminOrders({ status, cursor, limit }) {
      const q = {};
      if (status) q.status = status;
      if (cursor) {
        const [cAt, cId] = cursor.split("|");
        if (cAt && cId)
          q.$or = [
            { createdAt: { $lt: cAt } },
            { createdAt: cAt, _id: { $lt: cId } },
          ];
      }
      const cur = db
        .collection("orders")
        .find(q)
        .sort({ createdAt: -1, _id: -1 });
      return (limit ? cur.limit(limit) : cur.limit(5000)).toArray();
    },
    async listPublicProducts({ categoryIds, cursor, limit }) {
      const q = { active: true, category: { $in: categoryIds } };
      if (cursor) {
        const [cAt, cId] = cursor.split("|");
        if (cAt && cId)
          q.$or = [
            { createdAt: { $lt: cAt } },
            { createdAt: cAt, _id: { $lt: cId } },
          ];
      }
      const cur = db
        .collection("products")
        .find(q)
        .sort({ createdAt: -1, _id: -1 });
      return (limit ? cur.limit(limit) : cur.limit(5000)).toArray();
    },
    async listAdminProducts({ cursor, limit }) {
      const q = {};
      if (cursor) {
        const [cAt, cId] = cursor.split("|");
        if (cAt && cId)
          q.$or = [
            { createdAt: { $lt: cAt } },
            { createdAt: cAt, _id: { $lt: cId } },
          ];
      }
      const cur = db
        .collection("products")
        .find(q)
        .sort({ createdAt: -1, _id: -1 });
      return (limit ? cur.limit(limit) : cur.limit(5000)).toArray();
    },
    async get(name, id) {
      return db.collection(name).findOne({ _id: id });
    },
    async insert(name, value) {
      await db.collection(name).insertOne(value);
      return value;
    },
    async update(name, id, version, fields) {
      const r = await db
        .collection(name)
        .updateOne(
          { _id: id, version },
          { $set: { ...fields, version: version + 1 } },
        );
      return r.matchedCount ? db.collection(name).findOne({ _id: id }) : null;
    },
    async health() {
      await db.command({ ping: 1 }, { signal: AbortSignal.timeout(5000) });
      return true;
    },
    async prepareQueryIndexes() {
      await ensureIndexes(db, queryIndexes);
    },
    async close() {
      await client.close();
    },
  };
}
