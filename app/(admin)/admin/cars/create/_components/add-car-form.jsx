"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { toast } from "sonner";
import { Camera, Upload, X, Loader2, CheckCircle } from "lucide-react";
import { useDropzone } from "react-dropzone";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import Image from "next/image";

import { addCar, processCarImageWithAI } from "@/actions/cars";
import useFetch from "@/hooks/use-fetch";

const IMAGE_LABELS = [
  "Front exterior",
  "Rear exterior",
  "Left side exterior",
  "Right side exterior",
  "Interior (front seats/overview)",
  "Interior (other details)",
  "Odometer",
];

const fuelTypes = ["Petrol", "Diesel", "Electric", "Hybrid", "Plug-in Hybrid"];
const transmissions = ["Automatic", "Manual", "Semi-Automatic"];
const bodyTypes = ["SUV", "Sedan", "Hatchback", "Convertible", "Coupe", "Wagon", "Pickup"];
const carStatuses = ["AVAILABLE", "UNAVAILABLE", "SOLD"];

const carFormSchema = z.object({
  make: z.string().min(1, "Make is required"),
  model: z.string().min(1, "Model is required"),
  year: z.string().refine((val) => {
    const year = parseInt(val);
    return !isNaN(year) && year >= 1900 && year <= new Date().getFullYear() + 1;
  }, "Valid year required"),
  price: z.string().min(1, "Price is required"),
  mileage: z.string().min(1, "Mileage is required"),
  color: z.string().min(1, "Color is required"),
  fuelType: z.string().min(1, "Fuel type is required"),
  transmission: z.string().min(1, "Transmission is required"),
  bodyType: z.string().min(1, "Body type is required"),
  seats: z.string().optional(),
  description: z.string().min(10, "Description must be at least 10 characters"),
  status: z.enum(["AVAILABLE", "UNAVAILABLE", "SOLD"]),
  featured: z.boolean().default(false),
});

export const AddCarForm = () => {
  const router = useRouter();
  const [uploadedImages, setUploadedImages] = useState(Array(7).fill(null)); // 7 File objects
  const [imagePreviews, setImagePreviews] = useState(Array(7).fill("")); // preview URLs
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [aiConfidence, setAiConfidence] = useState(null); 
  const [aiSuggested, setAiSuggested] = useState(false); // Flag to indicate AI has suggested

  const {
    register,
    setValue,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm({
    resolver: zodResolver(carFormSchema),
    defaultValues: {
      make: "",
      model: "",
      year: "",
      price: "",
      mileage: "",
      color: "",
      fuelType: "",
      transmission: "",
      bodyType: "",
      seats: "",
      description: "",
      status: "AVAILABLE",
      featured: false,
    },
  });

  const { loading: addCarLoading, fn: addCarFn, data: addCarResult, error: addCarError } = useFetch(addCar);
  const { loading: processLoading, fn: processFn, data: processResult, error: processError } = useFetch(processCarImageWithAI);

  // Handle AI suggestion result
  useEffect(() => {
    if (processResult?.success && processResult.data) {
      const details = processResult.data;
      // Auto-fill form fields
      setValue("make", details.make || "");
      setValue("model", details.model || "");
      setValue("year", details.year?.toString() || "");
      setValue("color", details.color || "");
      setValue("mileage", details.mileage?.toString() || "");
      setValue("fuelType", details.fuelType || "");
      setValue("transmission", details.transmission || "");
      setValue("bodyType", details.bodyType || "");
      setValue("price", details.price?.toString() || "");
      setValue("description", details.description || "");

      setAiConfidence(details.confidence || 0); // Lưu confidence
      setAiSuggested(true);
      setIsProcessingAI(false);
      
      toast.success(`AI suggested car details: ${details.make} ${details.model} ${details.year}`, {
        description: "Please review and edit if needed before saving.",
      });
    }
  }, [processResult, setValue]);

  useEffect(() => {
    if (processError) {
      toast.error("AI analysis failed: " + (processError.message || "Unknown error"));
      setIsProcessingAI(false);
    }
  }, [processError]);

  // Drop handler for each slot
  const onDrop = useCallback((acceptedFiles, slotIndex) => {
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
  }, [imagePreviews, uploadedImages]);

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

  // Call AI when all 7 images are uploaded
  const handleAnalyzeWithAI = async () => {
    const validImages = uploadedImages.filter(img => img !== null);
    if (validImages.length !== 7) {
      toast.error("Please upload exactly 7 images in order!");
      return;
    }

    setIsProcessingAI(true);
    setAiSuggested(false);
    await processFn(validImages); // Pass array of 7 Files
  };

  const onSubmit = async (data) => {
    const validImages = uploadedImages.filter(img => img !== null);
    if (validImages.length !== 7) {
      toast.error("Exactly 7 images are required to add a car!");
      return;
    }

    const carData = {
      ...data,
      year: parseInt(data.year),
      price: parseFloat(data.price),
      mileage: parseInt(data.mileage),
      seats: data.seats ? parseInt(data.seats) : null,
    };

    await addCarFn({ carData, images: validImages.map(file => file) });
  };

  useEffect(() => {
    if (addCarResult?.success) {
      toast.success("Car added successfully!");
      router.push("/admin/cars");
    }
  }, [addCarResult, router]);

  useEffect(() => {
    if (addCarError) {
      toast.error("Failed to add car: " + (addCarError.message || "Unknown error"));
    }
  }, [addCarError]);

  const hasAllImages = uploadedImages.filter(Boolean).length === 7;

  return (
    <Card className="max-w-6xl mx-auto">
      <CardHeader>
        <CardTitle>Add New Car to Showroom</CardTitle>
        <CardDescription>
          Upload exactly 7 images in order → AI will auto-suggest details → Review and save
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
          {/* Upload 7 images */}
          <div>
            <Label className="text-lg font-semibold">Car Images (exactly 7 required)</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 mt-4">
              {dropzones.map(({ getRootProps, getInputProps, isDragActive, label, index }) => (
                <div key={index} className="space-y-2">
                  <p className="text-sm font-medium text-center">{label}</p>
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

            <div className="mt-6 flex flex-col items-center gap-3">
              <Button
                type="button"
                size="lg"
                onClick={handleAnalyzeWithAI}
                disabled={isProcessingAI || processLoading || !hasAllImages || aiSuggested}
                className="gap-2"
              >
                {isProcessingAI || processLoading ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    AI analyzing 7 images...
                  </>
                ) : aiSuggested ? (
                  <>
                    <CheckCircle className="h-5 w-5" />
                    AI suggestion received
                  </>
                ) : (
                  <>
                    <Camera className="h-5 w-5" />
                    Analyze with AI & Suggest Details
                  </>
                )}
              </Button>
              {/* AI Confidence Badge - Chỉ hiện khi đã có gợi ý */}
              {aiSuggested && aiConfidence !== null && (
                <div className="flex items-center gap-3 px-6 py-3 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-300 rounded-full shadow-sm">
                  <div className="text-sm font-medium text-blue-800">AI Confidence</div>
                  <div className="text-2xl font-bold text-indigo-900">
                    {(aiConfidence * 100).toFixed(0)}%
                  </div>
                  <div className="text-xs text-blue-600">
                    {aiConfidence >= 0.9 ? "Excellent" :
                    aiConfidence >= 0.8 ? "Very Good" :
                    aiConfidence >= 0.7 ? "Good" :
                    aiConfidence >= 0.6 ? "Moderate" : "Low"}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Car information form */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <Label>Make *</Label>
              <Input {...register("make")} placeholder="Toyota, Honda..." />
              {errors.make && <p className="text-red-500 text-sm">{errors.make.message}</p>}
            </div>
            <div>
              <Label>Model *</Label>
              <Input {...register("model")} placeholder="Camry, Civic..." />
              {errors.model && <p className="text-red-500 text-sm">{errors.model.message}</p>}
            </div>
            <div>
              <Label>Year *</Label>
              <Input {...register("year")} placeholder="2023" />
              {errors.year && <p className="text-red-500 text-sm">{errors.year.message}</p>}
            </div>
            <div>
              <Label>Price (USD) *</Label>
              <Input {...register("price")} placeholder="25000" />
              {errors.price && <p className="text-red-500 text-sm">{errors.price.message}</p>}
            </div>
            <div>
              <Label>Mileage (km) *</Label>
              <Input {...register("mileage")} placeholder="30000" />
              {errors.mileage && <p className="text-red-500 text-sm">{errors.mileage.message}</p>}
            </div>
            <div>
              <Label>Color *</Label>
              <Input {...register("color")} placeholder="White" />
              {errors.color && <p className="text-red-500 text-sm">{errors.color.message}</p>}
            </div>
            <div>
              <Label>Fuel Type *</Label>
              <Select onValueChange={(value) => setValue("fuelType", value)} value={watch("fuelType")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select fuel type" />
                </SelectTrigger>
                <SelectContent>
                  {fuelTypes.map((type) => (
                    <SelectItem key={type} value={type}>{type}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Transmission *</Label>
              <Select onValueChange={(value) => setValue("transmission", value)} value={watch("transmission")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select transmission" />
                </SelectTrigger>
                <SelectContent>
                  {transmissions.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Body Type *</Label>
              <Select onValueChange={(value) => setValue("bodyType", value)} value={watch("bodyType")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select body type" />
                </SelectTrigger>
                <SelectContent>
                  {bodyTypes.map((bt) => (
                    <SelectItem key={bt} value={bt}>{bt}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Seats</Label>
              <Input {...register("seats")} placeholder="5" />
            </div>
            <div>
              <Label>Status *</Label>
              <Select onValueChange={(value) => setValue("status", value)} defaultValue="AVAILABLE">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {carStatuses.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="flex items-center gap-2">
                <input type="checkbox" {...register("featured")} className="scale-125" />
                Featured
              </Label>
            </div>
          </div>

          <div>
            <Label>Description *</Label>
            <Textarea {...register("description")} rows={5} placeholder="Detailed car description..." />
            {errors.description && <p className="text-red-500 text-sm">{errors.description.message}</p>}
          </div>

          <div className="flex justify-end gap-4">
            <Button type="submit" size="lg" disabled={addCarLoading || !hasAllImages}>
              {addCarLoading ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Saving car...
                </>
              ) : (
                "Save Car to Showroom"
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};