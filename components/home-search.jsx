"use client";

import { useState, useEffect } from "react";
import { Search, Upload, Camera, X, AlertCircle, Car, Calendar, Gauge, Palette, Wrench, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useDropzone } from "react-dropzone";
import { useRouter } from "next/navigation";
import { processImageSearch } from "@/actions/home";
import useFetch from "@/hooks/use-fetch";
import Image from "next/image";
import { CarCard } from "@/components/car-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const IMAGE_LABELS = [
  "Front",
  "Rear",
  "Left side",
  "Right side",
  "Interior (front seats/overview)",
  "Interior (other details)",
  "Odometer",
];

export function HomeSearch() {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState("");
  const [uploadedImages, setUploadedImages] = useState(Array(7).fill(null));
  const [imagePreviews, setImagePreviews] = useState(Array(7).fill(""));
  const [isImageSearchActive, setIsImageSearchActive] = useState(false);

  // State to store AI results
  const [aiResult, setAiResult] = useState(null); // { extracted: {...}, suggestions: [...] }
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const {
    loading: isProcessing,
    fn: processImageFn,
    data: processResult,
    error: processError,
  } = useFetch(processImageSearch);

  // Handle backend result
  useEffect(() => {
    if (processResult?.success) {
      setAiResult(processResult.data);
      setIsAnalyzing(false);
      toast.success("Analysis successful! Here is your old car information and upgrade suggestions");
    }
  }, [processResult]);

  useEffect(() => {
    if (processError) {
      toast.error("Image analysis failed: " + (processError.message || "Unknown error"));
      setIsAnalyzing(false);
    }
  }, [processError]);

  // Drop handler for each slot
  const onDrop = (acceptedFiles, slotIndex) => {
    const file = acceptedFiles[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must not exceed 10MB");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const newPreviews = [...imagePreviews];
      newPreviews[slotIndex] = reader.result;
      setImagePreviews(newPreviews);

      const newImages = [...uploadedImages];
      newImages[slotIndex] = file;
      setUploadedImages(newImages);

      toast.success(`Uploaded: ${IMAGE_LABELS[slotIndex]}`);
    };
    reader.readAsDataURL(file);
  };

  const dropzones = IMAGE_LABELS.map((label, index) => {
    const { getRootProps, getInputProps, isDragActive } = useDropzone({
      onDrop: (files) => onDrop(files, index),
      accept: { "image/*": [] },
      multiple: false,
      noClick: !!imagePreviews[index],
    });

    return { getRootProps, getInputProps, isDragActive, label, index };
  });

  const removeImage = (index) => {
    const newPreviews = [...imagePreviews];
    newPreviews[index] = "";
    setImagePreviews(newPreviews);

    const newImages = [...uploadedImages];
    newImages[index] = null;
    setUploadedImages(newImages);
  };

  const handleImageSearch = async (e) => {
    e.preventDefault();

    const validImages = uploadedImages.filter((img) => img !== null);
    if (validImages.length !== 7) {
      toast.error("Please upload exactly 7 images as instructed!");
      return;
    }

    setIsAnalyzing(true);
    setAiResult(null); // Reset previous results
    await processImageFn(validImages);
  };

  const handleTextSearch = (e) => {
    e.preventDefault();
    if (!searchTerm.trim()) {
      toast.error("Please enter a search keyword");
      return;
    }
    router.push(`/cars?search=${encodeURIComponent(searchTerm)}`);
  };

  const hasAllImages = uploadedImages.filter(Boolean).length === 7;

  return (
    <div>
      {/* Text search form */}
      <form onSubmit={handleTextSearch}>
        <div className="relative flex items-center">
          <Search className="absolute left-3 w-5 h-5" />
          <Input
            type="text"
            placeholder="Enter make, model, or use AI to check your old car..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10 pr-12 py-6 w-full rounded-full border-gray-300 bg-white/95 backdrop-blur-sm"
          />

          <div className="absolute right-[100px]">
            <Camera
              size={35}
              onClick={() => setIsImageSearchActive(!isImageSearchActive)}
              className="cursor-pointer rounded-xl p-1.5 transition-all"
              style={{
                background: isImageSearchActive ? "black" : "",
                color: isImageSearchActive ? "white" : "",
              }}
            />
          </div>

          <Button type="submit" className="absolute right-2 rounded-full">
            Search
          </Button>
        </div>
      </form>

      {/* 7-image upload form + results */}
      {isImageSearchActive && (
        <div className="mt-8 space-y-8">
          <form onSubmit={handleImageSearch} className="space-y-6">
            <div className="text-center mb-6">
              <h3 className="text-2xl font-bold mb-2 text-gray-300">
                Check Your Old Car & Get Upgrade Suggestions
              </h3>
              <p className="text-gray-400">
                Upload <strong>exactly 7 images</strong> in order for accurate AI analysis
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {dropzones.map(({ getRootProps, getInputProps, isDragActive, label, index }) => (
                <div key={index} className="space-y-2">
                  <p className="text-sm font-medium text-center text-gray-600">{label}</p>
                  <div
                    {...getRootProps()}
                    className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all h-48 flex flex-col items-center justify-center
                      ${isDragActive ? "border-blue-500 bg-blue-50" : "border-gray-300"}
                      ${imagePreviews[index] ? "bg-gray-50" : ""}`}
                  >
                    <input {...getInputProps()} />
                    {imagePreviews[index] ? (
                      <div className="relative w-full h-full">
                        <Image
                          src={imagePreviews[index]}
                          alt={label}
                          fill
                          className="object-contain rounded-lg"
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="destructive"
                          className="absolute top-1 right-1 h-7 w-7"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeImage(index);
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <Upload className="h-10 w-10 text-gray-400 mb-2" />
                        <p className="text-xs text-gray-500">
                          {isDragActive ? "Drop image here" : "Drag & drop or click"}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full text-gray-100"
              disabled={isProcessing || isAnalyzing || !hasAllImages}
            >
              {isAnalyzing || isProcessing ? (
                <>Analyzing 7 images with AI...</>
              ) : (
                <>Analyze Car & Get Upgrade Suggestions</>
              )}
            </Button>
          </form>

          {/* ==================== AI RESULTS ==================== */}
          {aiResult && (
            <div className="space-y-8 animate-in fade-in duration-500">
              {/* Old car information from AI */}
              <Card className="border-2 border-blue-200 bg-blue-50/50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-blue-900">
                    <Car className="h-6 w-6" />
                    Your Old Car Information (AI Analysis)
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="mb-8 p-6 bg-gradient-to-r from-indigo-50 to-blue-50 border-2 border-indigo-200 rounded-xl text-center shadow-sm">
                    <p className="text-sm font-medium text-indigo-700 uppercase tracking-wider">AI Analysis Confidence</p>
                    <p className="text-5xl font-extrabold text-indigo-900 mt-3">
                      {(aiResult.extracted.confidence * 100).toFixed(0)}%
                    </p>
                    <p className="text-sm text-indigo-600 mt-3 font-medium">
                      {aiResult.extracted.confidence >= 0.9 ? "Excellent - Highly reliable results" :
                      aiResult.extracted.confidence >= 0.8 ? "Very Good - Strong confidence" :
                      aiResult.extracted.confidence >= 0.7 ? "Good - Generally reliable" :
                      aiResult.extracted.confidence >= 0.6 ? "Moderate - Review recommended" :
                      "Low - Please verify manually"}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Calendar className="h-5 w-5 text-gray-600" />
                        <div>
                          <p className="text-sm text-gray-600">Make & Model</p>
                          <p className="font-semibold text-lg">
                            {aiResult.extracted.make} {aiResult.extracted.model}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Gauge className="h-5 w-5 text-gray-600" />
                        <div>
                          <p className="text-sm text-gray-600">Year</p>
                          <p className="font-semibold">{aiResult.extracted.year}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Gauge className="h-5 w-5 text-gray-600" />
                        <div>
                          <p className="text-sm text-gray-600">Mileage</p>
                          <p className="font-semibold">
                            {aiResult.extracted.mileage.toLocaleString()} km
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Palette className="h-5 w-5 text-gray-600" />
                        <div>
                          <p className="text-sm text-gray-600">Color</p>
                          <p className="font-semibold capitalize">{aiResult.extracted.color}</p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Wrench className="h-5 w-5 text-gray-600" />
                        <div>
                          <p className="text-sm text-gray-600">Body Condition</p>
                          <p className="font-semibold">{aiResult.extracted.bodyCondition}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Wrench className="h-5 w-5 text-gray-600" />
                        <div>
                          <p className="text-sm text-gray-600">Interior Condition</p>
                          <p className="font-semibold">{aiResult.extracted.interiorCondition}</p>
                        </div>
                      </div>
                      {aiResult.extracted.notableDamage.length > 0 && (
                        <div className="flex items-start gap-3">
                          <AlertCircle className="h-5 w-5 text-orange-600 mt-0.5" />
                          <div>
                            <p className="text-sm text-gray-600">Notable Damage</p>
                            <ul className="text-sm list-disc list-inside text-orange-700">
                              {aiResult.extracted.notableDamage.map((dmg, i) => (
                                <li key={i}>{dmg}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        <DollarSign className="h-5 w-5 text-green-600" />
                        <div>
                          <p className="text-sm text-gray-600">Estimated Market Price (USD)</p>
                          <p className="font-bold text-2xl text-green-700">
                            ${aiResult.extracted.estimatedPriceUSD?.toLocaleString() || "N/A"}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Suggested cars */}
              {aiResult.suggestions.length > 0 ? (
                <div>
                  <h3 className="text-2xl font-bold mb-6 text-center">
                    Suggested Similar or Upgrade Cars in Showroom
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {aiResult.suggestions.map((car) => (
                      <CarCard key={car.id} car={car} />
                    ))}
                  </div>
                </div>
              ) : (
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>No matching cars found</AlertTitle>
                  <AlertDescription>
                    Currently, the showroom does not have cars similar to your old car. Try searching manually or contact us!
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {/* Loading state while analyzing */}
          {isAnalyzing && (
            <div className="text-center py-12">
              <div className="inline-flex items-center gap-3 text-lg">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                <span>AI is analyzing your 7 images...</span>
              </div>
              <p className="text-gray-500 mt-2">Please wait a moment</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}