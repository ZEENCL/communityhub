require('dotenv').config();
const app = require('./app');
const connectDB = require('./db');
const port = process.env.PORT || 5000;

connectDB().then(() => {
  app.listen(port, () => console.log(`CommunityHub API running at http://localhost:${port}`));
}).catch((error) => {
  console.error('Could not connect to MongoDB:', error.message);
  process.exit(1);
});
