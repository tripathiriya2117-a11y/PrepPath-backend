const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const Groq = require('groq-sdk');

// 1. Load env variables immediately
dotenv.config();

const app = express();

// Enable CORS for Vercel and all clients
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

// 2. Define Mongoose Schema and Model
const studyPlanSchema = new mongoose.Schema({
  topic: String,
  context: String,
  modules: Array,
  createdAt: { type: Date, default: Date.now }
});
const StudyPlan = mongoose.models.StudyPlan || mongoose.model('StudyPlan', studyPlanSchema);

// 3. Initialize Groq SDK
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// 4. API ROUTES

// --- A. Generate Path Route (Strict JSON) ---
app.post('/api/generate-path', async (req, res) => {
  try {
    const { topic, context } = req.body;

    if (!topic) {
      return res.status(400).json({ error: 'Topic is required' });
    }

    const prompt = `You are an expert curriculum designer. Generate a structured learning roadmap for the topic: "${topic}". 
Context/Target Level: ${context || 'General'}.

Return ONLY a raw JSON object with the following structure (no surrounding text or explainers):
{
  "topic": "${topic}",
  "context": "${context || 'General'}",
  "modules": [
    {
      "moduleName": "Module 1: Foundations",
      "subtopics": [
        {
          "name": "Subtopic Name",
          "description": "Short 1-2 sentence overview of what to learn.",
          "depth": "Conceptual",
          "hours": 2,
          "isCompleted": false
        }
      ]
    }
  ]
}`;

    const completion = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'llama3-8b-8192',
      response_format: { type: 'json_object' },
    });

    const responseText = completion.choices[0]?.message?.content;
    const parsedData = JSON.parse(responseText);

    // Save to MongoDB
    const newPlan = new StudyPlan({
      topic: parsedData.topic || topic,
      context: parsedData.context || context || 'General',
      modules: parsedData.modules || []
    });

    const savedPlan = await newPlan.save();
    return res.json(savedPlan);

  } catch (error) {
    console.error('Error generating path with Groq:', error);
    return res.status(500).json({ error: 'Failed to generate study roadmap.' });
  } catch (error) {
    console.error('Error generating path with Groq:', error.message || error);
    return res.status(500).json({ 
    error: 'Failed to generate study roadmap.', 
    details: error.message 
  });
}
});

// --- B. Get All Paths Route ---
app.get('/api/paths', async (req, res) => {
  try {
    const histories = await StudyPlan.find().sort({ createdAt: -1 });
    return res.json(histories);
  } catch (error) {
    console.error('Error fetching history:', error);
    return res.status(500).json({ error: 'Failed to fetch history' });
  }
});

// --- C. Update Subtopic Completion Status Route ---
app.patch('/api/paths/:planId/subtopics/:subtopicName', async (req, res) => {
  try {
    const { planId, subtopicName } = req.params;
    const { isCompleted } = req.body;

    const updatedPlan = await StudyPlan.findOneAndUpdate(
      { _id: planId, "modules.subtopics.name": subtopicName },
      { $set: { "modules.$[].subtopics.$[subtopic].isCompleted": isCompleted } },
      { 
        arrayFilters: [{ "subtopic.name": subtopicName }],
        returnDocument: 'after'  
      }
    );

    if (!updatedPlan) {
      return res.status(404).json({ error: 'Study plan or subtopic name not found' });
    }

    return res.json(updatedPlan);
  } catch (error) {
    console.error('Error updating subtopic:', error);
    return res.status(500).json({ error: 'Failed to update subtopic' });
  }
});

// 5. Connect to MongoDB and start the server
console.log('🔄 Attempting to connect to MongoDB...');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/preppath';

mongoose.connect(MONGO_URI, {
  serverSelectionTimeoutMS: 5000, 
})
.then(() => {
  console.log('💾 MongoDB Connected Successfully!');
  
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`🚀 Server safely running on port ${PORT}`);
  });
})
.catch(err => {
  console.error('❌ CRITICAL: MongoDB completely failed to connect at startup:');
  console.error(err.message);
});