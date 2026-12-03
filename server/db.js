const mongoose = require('mongoose');

let cached = global.__communityHubMongo;
if (!cached) cached = global.__communityHubMongo = { conn: null, promise: null };

async function connectDB() {
  if (cached.conn) return cached.conn;
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is missing. Add your MongoDB Atlas connection string to .env.');
  }
  if (!cached.promise) {
    cached.promise = mongoose.connect(process.env.MONGODB_URI, {
      dbName: 'communityhub',
      serverSelectionTimeoutMS: 10000
    }).then((mongooseInstance) => mongooseInstance).catch((error) => {
      cached.promise = null;
      throw error;
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}

module.exports = connectDB;
