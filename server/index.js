const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.get('/api/hello', (req, res) => {
  res.json({ message: 'Server ทำงานแล้ว' });
});

app.listen(5000, () => console.log('Server running on port 5000'));