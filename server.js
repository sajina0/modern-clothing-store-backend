require("dotenv").config();
const express = require("express");
const connectDB = require("./src/dbConfig");
const cors = require("cors");
// const app = express();
// const PORT = process.env.PORT || 8080;

const app = express();
//Connect to database
connectDB();

//Middleware
app.use(cors());
app.use(express.json());
// app.use(express.urlencoded({ extended: true }));

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});