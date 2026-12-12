"use server";

import { GoogleGenerativeAI } from "@google/generative-ai";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { v4 as uuidv4 } from "uuid";
import { db } from "@/lib/prisma";
import { createClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";
import { serializeCarData } from "@/lib/helpers";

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

// === PROCESS 7 IMAGES WITH GEMINI - USED FOR ADMIN ADD CAR ===
export async function processCarImageWithAI(imageFiles) {
  if (!Array.isArray(imageFiles) || imageFiles.length !== 7) {
    throw new Error("Exactly 7 images are required in the specified order.");
  }

  try {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error("Gemini API key is not configured.");
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    // Convert 7 images to parts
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
You are a professional car appraiser and identifier.

Based on exactly 7 images in the following order:
1. Front exterior
2. Rear exterior
3. Left side exterior
4. Right side exterior
5. Interior overview
6. Interior details
7. Odometer (clearly showing mileage)

Perform the following tasks:

1. Extract the most accurate car information:
   - Make (brand)
   - Model
   - Year (production year)
   - Color (main exterior color)
   - Mileage (from odometer image)
   - Fuel type (Petrol/Diesel/Electric/Hybrid - best guess)
   - Transmission (Automatic/Manual - best guess)
   - Body type (SUV/Sedan/Hatchback ...)
   - Estimated market price: current value of this car (in USD, integer)

2. Evaluate the quality of the 4 exterior images (images 1-4):
   - Select the best quality image (clearest, best lighting) for thumbnail (return index: 0, 1, 2, or 3).

3. Detailed analysis for storage:
   - Exterior and interior condition
   - Notable damage (if any)
   - Interior highlights

Return ONLY one JSON object, no additional explanation:

{
  "make": "",
  "model": "",
  "year": "",
  "color": "",
  "mileage": "",
  "fuelType": "",
  "transmission": "",
  "bodyType": "",
  "price": "",
  "description": "Short attractive listing description in English (2-3 sentences)",
  "bestThumbnailIndex": 0,
  "aiAnalysis": {
    "bodyCondition": "Excellent/Good/Fair/Poor",
    "interiorCondition": "Excellent/Good/Fair/Poor",
    "notableDamage": ["heavy scratch on right side", "minor dent on front bumper"],
    "interiorHighlights": ["premium leather seats", "large touchscreen", "sunroof"],
    "overallNotes": ""
  },
  "confidence": 0.0
}

- bestThumbnailIndex: index from 0 to 3 (images 1-4)
- notableDamage: array of strings, empty if none
- confidence: 0.0 to 1.0
`;

    const result = await model.generateContent([...imageParts, prompt]);
    const response = await result.response;
    const text = response.text();
    const cleanedText = text.replace(/```(?:json)?\n?/g, "").trim();

    let carDetails;
    try {
      carDetails = JSON.parse(cleanedText);
    } catch (parseError) {
      console.error("JSON parsing failed:", parseError);
      console.log("Raw AI response:", text);
      throw new Error("AI returned invalid format.");
    }

    return {
      success: true,
      data: carDetails,
    };

  } catch (error) {
    console.error("Gemini AI error:", error);
    throw new Error("AI analysis failed: " + error.message);
  }
}

// === ADD CAR - UPDATED TO SAVE THUMBNAIL + AI ANALYSIS ===
export async function addCar({ carData, images }) {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    const user = await db.user.findUnique({
      where: { clerkUserId: userId },
    });
    if (!user || user.role !== "ADMIN") throw new Error("Unauthorized");

    // STRICT VALIDATION: exactly 7 valid File objects
    if (!Array.isArray(images) || images.length !== 7) {
      throw new Error("Exactly 7 images are required.");
    }

    const validFiles = images.filter(file => 
      file && 
      file instanceof File && 
      file.type.startsWith("image/")
    );

    if (validFiles.length !== 7) {
      throw new Error("All 7 images must be valid image files. Please check again.");
    }

    const carId = uuidv4();
    const folderPath = `cars/${carId}`;

    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const imageUrls = [];

    // Safely upload each image
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];

      if (!file.arrayBuffer) {
        throw new Error(`Image ${i + 1} is invalid.`);
      }

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);

      const fileName = file.name || `image-${i}.jpeg`;
      const fileExtension = fileName.split(".").pop()?.toLowerCase() || "jpeg";
      const validExtensions = ["jpeg", "jpg", "png", "webp"];
      const ext = validExtensions.includes(fileExtension) ? fileExtension : "jpeg";

      const uploadFileName = `image-${i}.${ext}`;
      const filePath = `${folderPath}/${uploadFileName}`;

      const { error } = await supabase.storage
        .from("car-images")
        .upload(filePath, buffer, {
          contentType: file.type || `image/${ext}`,
          upsert: true,
        });

      if (error) {
        console.error("Upload error:", error);
        throw new Error(`Failed to upload image ${i + 1}: ${error.message}`);
      }

      const publicUrl = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/car-images/${filePath}`;
      imageUrls.push(publicUrl);
    }

    // === INITIALIZE DEFAULT VALUES ===
    let thumbnail = imageUrls[0];
    let aiAnalysis = {
      bodyCondition: "Good",
      interiorCondition: "Good",
      notableDamage: [],
      interiorHighlights: [],
      overallNotes: "",
      detectedDamageHF: [], // Results from beingamit99/car_damage_detection model
    };
    let appearanceVector = null;

    // === 1. GEMINI ANALYSIS (keep for main info + best thumbnail selection) ===
    try {
      const geminiResult = await processCarImageWithAI(validFiles);
      if (geminiResult.success && geminiResult.data) {
        const bestIndex = geminiResult.data.bestThumbnailIndex;
        if (typeof bestIndex === "number" && bestIndex >= 0 && bestIndex <= 3) {
          thumbnail = imageUrls[bestIndex];
        }
        if (geminiResult.data.aiAnalysis) {
          aiAnalysis = { ...aiAnalysis, ...geminiResult.data.aiAnalysis };
        }
      }
    } catch (e) {
      console.warn("Gemini analysis failed, using defaults:", e);
    }

    // === 2. HUGGING FACE DAMAGE DETECTION (beingamit99/car_damage_detection) ===
    const hfDamageResults = [];
    const damageLabelsEn = {
      "Crack": "Crack",
      "Scratch": "Scratch",
      "Tire Flat": "Flat Tire",
      "Dent": "Dent",
      "Glass Shatter": "Glass Shatter",
      "Lamp Broken": "Broken Lamp",
    };

    for (let i = 0; i < 4; i++) { // Only check 4 exterior images
      try {
        const base64 = await fileToBase64(validFiles[i]);
        const result = await hfInference("beingamit99/car_damage_detection", {
          inputs: base64,
        });

        if (result && Array.isArray(result) && result.length > 0) {
          const top = result.reduce((a, b) => (a.score > b.score ? a : b));
          if (top.score > 0.5) { // Confidence threshold
            const labelEn = damageLabelsEn[top.label] || top.label;
            hfDamageResults.push(
              `Image ${i + 1} (${["Front", "Rear", "Left", "Right"][i]} view): ${labelEn} (${(top.score * 100).toFixed(0)}%)`
            );
          }
        }
      } catch (hfError) {
        console.warn(`HF damage detection failed on image ${i + 1}:`, hfError);
      }
    }

    if (hfDamageResults.length > 0) {
      aiAnalysis.detectedDamageHF = hfDamageResults;
      aiAnalysis.notableDamage = [...new Set([...aiAnalysis.notableDamage, ...hfDamageResults])];
    }

    // === 3. CLIP EMBEDDING (sentence-transformers/clip-ViT-B-32) ===
    try {
      const base64 = await fileToBase64(validFiles[0]); // Front image
      const clipResult = await hfInference("sentence-transformers/clip-ViT-B-32", {
        inputs: base64,
      });

      if (clipResult) {
        // HF usually returns [[vector]] or [vector]
        const vector = Array.isArray(clipResult[0]) ? clipResult[0] : clipResult;
        if (vector && vector.length === 512) {
          appearanceVector = vector;
        }
      }
    } catch (clipError) {
      console.warn("CLIP embedding failed:", clipError);
    }

    // === SAVE TO DATABASE ===
    const car = await db.car.create({
      data: {
        id: carId,
        make: carData.make,
        model: carData.model,
        year: carData.year,
        price: carData.price,
        mileage: carData.mileage,
        color: carData.color,
        fuelType: carData.fuelType,
        transmission: carData.transmission,
        bodyType: carData.bodyType,
        seats: carData.seats,
        description: carData.description,
        status: carData.status,
        featured: carData.featured,
        images: imageUrls,
        thumbnail: thumbnail,
        aiAnalysis: aiAnalysis,
        appearanceVector: appearanceVector ? { set: appearanceVector } : undefined,
      },
    });

    revalidatePath("/admin/cars");
    revalidatePath("/cars");

    return {
      success: true,
      car: {
        ...car,
        price: parseFloat(car.price.toString()),
      },
    };

  } catch (error) {
    console.error("Add car error:", error);
    throw new Error("Error adding car: " + error.message);
  }
}

// Fetch all cars with simple search
export async function getCars(search = "") {
  try {
    // Build where conditions
    let where = {};

    // Add search filter
    if (search) {
      where.OR = [
        { make: { contains: search, mode: "insensitive" } },
        { model: { contains: search, mode: "insensitive" } },
        { color: { contains: search, mode: "insensitive" } },
      ];
    }

    // Execute main query
    const cars = await db.car.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    const serializedCars = cars.map(serializeCarData);

    return {
      success: true,
      data: serializedCars,
    };
  } catch (error) {
    console.error("Error fetching cars:", error);
    return {
      success: false,
      error: error.message,
    };
  }
}

// Delete a car by ID
export async function deleteCar(id) {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    // First, fetch the car to get its images
    const car = await db.car.findUnique({
      where: { id },
      select: { images: true },
    });

    if (!car) {
      return {
        success: false,
        error: "Car not found",
      };
    }

    // Delete the car from the database
    await db.car.delete({
      where: { id },
    });

    // Delete the images from Supabase storage
    try {
      const cookieStore = await cookies();
      const supabase = createClient(cookieStore);

      // Extract file paths from image URLs
      const filePaths = car.images
        .map((imageUrl) => {
          const url = new URL(imageUrl);
          const pathMatch = url.pathname.match(/\/car-images\/(.*)/);
          return pathMatch ? pathMatch[1] : null;
        })
        .filter(Boolean);

      // Delete files from storage if paths were extracted
      if (filePaths.length > 0) {
        const { error } = await supabase.storage
          .from("car-images")
          .remove(filePaths);

        if (error) {
          console.error("Error deleting images:", error);
          // Continue even if image deletion fails
        }
      }
    } catch (storageError) {
      console.error("Error with storage operations:", storageError);
      // Continue even if storage operations fail
    }

    // Revalidate the cars list page
    revalidatePath("/admin/cars");

    return {
      success: true,
    };
  } catch (error) {
    console.error("Error deleting car:", error);
    return {
      success: false,
      error: error.message,
    };
  }
}

// Update car status or featured status
export async function updateCarStatus(id, { status, featured }) {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    const updateData = {};

    if (status !== undefined) {
      updateData.status = status;
    }

    if (featured !== undefined) {
      updateData.featured = featured;
    }

    // Update the car
    await db.car.update({
      where: { id },
      data: updateData,
    });

    // Revalidate the cars list page
    revalidatePath("/admin/cars");

    return {
      success: true,
    };
  } catch (error) {
    console.error("Error updating car status:", error);
    return {
      success: false,
      error: error.message,
    };
  }
}