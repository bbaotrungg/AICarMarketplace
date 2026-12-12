"use server";

import { GoogleGenerativeAI } from "@google/generative-ai";
import { db } from "@/lib/prisma";
import aj from "@/lib/arcjet";
import { request } from "@arcjet/next";

// Helper: Convert File to base64
async function fileToBase64(file) {
  const bytes = await file.arrayBuffer();
  const buffer = Buffer.from(bytes);
  return buffer.toString("base64");
}

// Hugging Face Inference Helper
async function hfInference(modelName, payload) {
  if (!process.env.HUGGINGFACE_API_KEY) {
    console.warn("HUGGINGFACE_API_KEY not set - skipping HF inference");
    return null;
  }

  try {
    const response = await fetch(
      `https://router.huggingface.co/models/${modelName}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.HUGGINGFACE_API_KEY}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        body: JSON.stringify(payload),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      console.warn(`HF ${modelName} error: ${response.status} - ${errText}`);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.warn(`HF ${modelName} request failed:`, error);
    return null;
  }
}

function serializeCarData(car) {
  return {
    ...car,
    price: car.price ? parseFloat(car.price.toString()) : 0,
    createdAt: car.createdAt?.toISOString(),
    updatedAt: car.updatedAt?.toISOString(),
  };
}

export async function getFeaturedCars(limit = 3) {
  try {
    const cars = await db.car.findMany({
      where: {
        featured: true,
        status: "AVAILABLE",
      },
      take: limit,
      orderBy: { createdAt: "desc" },
    });

    return cars.map(serializeCarData);
  } catch (error) {
    throw new Error("Error fetching featured cars: " + error.message);
  }
}

export async function processImageSearch(imageFiles) {
  if (!Array.isArray(imageFiles) || imageFiles.length !== 7) {
    throw new Error("Exactly 7 images are required in the specified order.");
  }

  try {
    const req = await request();
    const decision = await aj.protect(req, { requested: 1 });

    if (decision.isDenied()) {
      if (decision.reason.isRateLimit()) {
        throw new Error("Too many requests. Please try again in a few minutes.");
      }
      throw new Error("Request blocked by protection system.");
    }

    if (!process.env.GEMINI_API_KEY) {
      throw new Error("Gemini API key is not configured.");
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" }); // Better performance with 1.5-flash

    const imageParts = [];
    for (const file of imageFiles) {
      if (!file || !file.type.startsWith("image/")) continue;
      const base64Data = await fileToBase64(file);
      imageParts.push({
        inlineData: {
          data: base64Data,
          mimeType: file.type,
        },
      });
    }

    if (imageParts.length !== 7) {
      throw new Error("Some images are invalid or missing.");
    }

    const prompt = `
You are a professional used car appraiser.

Based on exactly 7 images in the following order:
1. Front
2. Rear
3. Left side
4. Right side
5. Interior (front seats/overview)
6. Interior (other details)
7. Odometer

Extract the most accurate information about this used car:

- Make (brand)
- Model
- Year (production year, can be a range like "2018-2020")
- Color (main color)
- Mileage (from odometer image)
- Body condition (Excellent / Good / Fair / Poor)
- Interior condition (Excellent / Good / Fair / Poor)
- Notable damage: list major damage if any
- Estimated market price: current value of this car (in USD, integer)

Return ONLY one JSON object, no additional explanation:

{
  "make": "",
  "model": "",
  "year": "",
  "color": "",
  "mileage": 0,
  "bodyCondition": "Good",
  "interiorCondition": "Good",
  "notableDamage": [],
  "estimatedPriceUSD": 0,
  "confidence": 0.0
}
`;

    const result = await model.generateContent([...imageParts, prompt]);
    const response = await result.response;
    const text = response.text();
    const cleanedText = text.replace(/```(?:json)?\n?/g, "").trim();

    let extractedData;
    try {
      extractedData = JSON.parse(cleanedText);
    } catch (parseError) {
      console.error("JSON parsing failed:", parseError);
      console.log("Raw AI response:", text);
      throw new Error("AI returned invalid format.");
    }

    // === SUGGESTIONS: PRIORITIZE CLIP SIMILARITY (appearance) ===
    let finalSuggestions = [];

    try {
      // Get embedding from user's front image (image 0)
      const base64Front = await fileToBase64(imageFiles[0]);
      const clipResult = await hfInference("sentence-transformers/clip-ViT-B-32", {
        inputs: base64Front,
      });

      let userVector = null;
      if (clipResult) {
        // HF may return [[vector]] or [vector]
        userVector = Array.isArray(clipResult[0]) ? clipResult[0] : clipResult;
        if (!Array.isArray(userVector) || userVector.length !== 512) {
          userVector = null;
        }
      }

      if (userVector) {
        // Highly accurate vector search using cosine distance
        const vectorMatches = await db.car.findMany({
          where: {
            status: "AVAILABLE",
            appearanceVector: { not: null }, // Only cars with stored vector (added by Admin)
          },
          orderBy: {
            appearanceVector: {
              _cosine_distance: userVector,
            },
          },
          take: 6,
        });

        if (vectorMatches.length > 0) {
          finalSuggestions = vectorMatches.map(serializeCarData);
          console.log(`Found ${finalSuggestions.length} visually similar cars using CLIP`);
        }
      }
    } catch (clipError) {
      console.warn("CLIP similarity search failed:", clipError);
    }

    // === FALLBACK: If no vector matches → use legacy logic (make + price) ===
    if (finalSuggestions.length === 0) {
      console.log("Using fallback: search by make + price");

      const estimatedPrice = extractedData.estimatedPriceUSD || 20000;
      const minPrice = Math.floor(estimatedPrice * 0.6);
      const maxPrice = Math.floor(estimatedPrice * 1.6);

      const suggestions = await db.car.findMany({
        where: {
          status: "AVAILABLE",
          make: {
            equals: extractedData.make || undefined,
            mode: "insensitive",
          },
          price: {
            gte: minPrice,
            lte: maxPrice,
          },
        },
        take: 6,
        orderBy: [
          { year: "desc" },
          { price: "asc" },
          { mileage: "asc" },
        ],
      });

      if (suggestions.length < 3) {
        const more = await db.car.findMany({
          where: {
            status: "AVAILABLE",
            price: {
              gte: minPrice * 0.8,
              lte: maxPrice * 1.2,
            },
          },
          take: 6,
          orderBy: [{ year: "desc" }, { price: "asc" }],
        });

        const combined = [...suggestions];
        for (const car of more) {
          if (!combined.find(c => c.id === car.id)) {
            combined.push(car);
            if (combined.length >= 6) break;
          }
        }
        finalSuggestions = combined.map(serializeCarData);
      } else {
        finalSuggestions = suggestions.map(serializeCarData);
      }
    }

    return {
      success: true,
      data: {
        extracted: {
          ...extractedData,
          estimatedPriceUSD: extractedData.estimatedPriceUSD,
        },
        suggestions: finalSuggestions,
      },
    };

  } catch (error) {
    console.error("Error in processImageSearch:", error);
    return {
      success: false,
      error: error.message || "Image analysis failed. Please try again.",
    };
  }
}