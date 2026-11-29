"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import { Card, SectionLabel } from "@/components/ui/Card";
import { Field, Input, Textarea, Select, FileUpload } from "@/components/ui/Input";
import BarangaySelect from "@/components/ui/BarangaySelect";
import LocationPinPicker from "@/components/ui/LocationPinPicker";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { submitWebReport } from "@/lib/liveData";
import { isCloudinaryConfigured, uploadPhoto } from "@/lib/cloudinary";
import { submitMissingReport } from "@/lib/db";
import { validateReportEvidence } from "@/lib/aiMatcher";

const BODY_BUILDS = ["Slim", "Average", "Athletic", "Heavy"];

const EMPTY_FORM = {
  firstName: "",
  middleName: "",
  lastName: "",
  age: "",
  gender: "Female",
  height: "",
  bodyBuild: "",
  hair: "",
  distinguishingMarks: "",
  lastSeenLocation: "",
  latitude: 10.308,
  longitude: 123.875,
  clothingDescription: "",
  dateMissing: "",
  timeMissing: "",
  circumstances: "",
  reporterName: "",
  relationship: "",
  contactNumber: "",
  barangay: "Labangon",
};

export default function ReportMissingPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [photoFiles, setPhotoFiles] = useState([]);
  const [formData, setFormData] = useState(EMPTY_FORM);

  function handleAddPhoto(file) {
    if (!file) return;
    setPhotoFiles((prev) => (prev.length >= 3 ? prev : [...prev, file]));
  }

  function handleRemovePhoto(index) {
    setPhotoFiles((prev) => prev.filter((_, i) => i !== index));
  }

  const needsSignIn = isFirebaseConfigured && !authLoading && !user;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (isFirebaseConfigured) {
      if (!user) {
        setError("Please sign in to submit a report.");
        return;
      }
      const fullName = [formData.firstName, formData.middleName, formData.lastName]
        .map((s) => s.trim())
        .filter(Boolean)
        .join(" ");
      const check = validateReportEvidence({
        isSighting: false,
        name: fullName,
        location: formData.lastSeenLocation,
        barangay: formData.barangay,
        photo: photoFiles[0] || null,
        description: formData.clothingDescription,
      });
      if (!check.valid) {
        setError(check.errorMessage);
        return;
      }
      setSubmitting(true);
      try {
        const photoUrls = [];
        if (photoFiles.length > 0) {
          if (!isCloudinaryConfigured) {
            window.alert("Photo hosting is not configured; submitting without the photo.");
          } else {
            const results = await Promise.allSettled(photoFiles.map((f) => uploadPhoto(f)));
            let failed = 0;
            for (const r of results) {
              if (r.status === "fulfilled" && r.value) photoUrls.push(r.value);
              else failed += 1;
            }
            if (failed > 0) {
              window.alert(
                `${failed} of ${photoFiles.length} photo(s) failed to upload. Submitting with the rest.`
              );
            }
          }
        }
        const { id } = await submitWebReport(
          {
            type: "missing",
            name: fullName,
            firstName: formData.firstName.trim(),
            middleName: formData.middleName.trim(),
            lastName: formData.lastName.trim(),
            age: formData.age,
            sex: formData.gender,
            height: formData.height,
            bodyBuild: formData.bodyBuild,
            hair: formData.hair.trim(),
            distinguishingMarks: formData.distinguishingMarks.trim(),
            location: formData.lastSeenLocation,
            latitude: formData.latitude,
            longitude: formData.longitude,
            description: formData.clothingDescription,
            photoUrl: photoUrls[0] || null,
            photoUrls,
            reporterName: formData.reporterName,
            contactNumber: formData.contactNumber,
            relationship: formData.relationship,
            eventDate: formData.dateMissing || null,
            eventTime: formData.timeMissing || null,
            dateMissing: formData.dateMissing,
            timeMissing: formData.timeMissing,
            circumstances: formData.circumstances,
            barangay: formData.barangay,
          },
          user
        );
        router.push(`/report-submitted?id=${id}`);
      } catch (err) {
        console.error(err);
        setError(
          err?.code === "permission-denied"
            ? "Submission was blocked by the database rules. Please contact support."
            : "Could not submit your report. Please check your connection and try again."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitMissingReport(formData);
      if (res.success) {
        router.push("/report-submitted");
      } else {
        alert("Submission failed: " + res.error);
      }
    } catch (err) {
      console.error(err);
      router.push("/report-submitted");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto">
        <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-1">
          Report a missing person
        </h1>
        <p className="text-sm text-ink-500 mb-8">
          Fill in as much detail as you can — barangay verification and AI
          matching happen automatically once you submit.
        </p>

        <form onSubmit={handleSubmit} className="space-y-8">
          {needsSignIn && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              You need to be signed in to file a report.{" "}
              <Link href="/sign-in" className="font-bold underline">
                Sign in
              </Link>{" "}
              or{" "}
              <Link href="/sign-up" className="font-bold underline">
                create an account
              </Link>{" "}
              (the same account works in the TraceNet mobile app).
            </div>
          )}
          <Card className="p-6">
            <SectionLabel>Person details (Step 1 of 3)</SectionLabel>
            <div className="mb-4">
              <FileUpload
                label={`Upload recent photo(s) (${photoFiles.length}/3)`}
                fileName={photoFiles.length > 0 ? `${photoFiles.length} photo(s) attached` : undefined}
                onChange={handleAddPhoto}
                hint="Add 2–3 clear photos for AI facial matching · JPG or PNG"
              />
              {photoFiles.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {photoFiles.map((f, idx) => (
                    <span
                      key={f.name + idx}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 border border-line px-3 py-1 text-xs text-navy-900"
                    >
                      {f.name}
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        className="text-ink-400 hover:text-red-600 font-bold"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Last name">
                <Input
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  placeholder="Ex. Dela Cruz"
                  required
                />
              </Field>
              <Field label="First name">
                <Input
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  placeholder="Ex. Juan"
                  required
                />
              </Field>
              <Field label="Middle name (optional)">
                <Input
                  value={formData.middleName}
                  onChange={(e) => setFormData({ ...formData, middleName: e.target.value })}
                  placeholder="Ex. Santos"
                />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Age">
                <Input
                  type="number"
                  value={formData.age}
                  onChange={(e) => setFormData({ ...formData, age: e.target.value })}
                  placeholder="Ex. 24"
                  required
                />
              </Field>
              <Field label="Gender">
                <Select
                  value={formData.gender}
                  onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </Select>
              </Field>
              <Field label="Height (cm)">
                <Input
                  type="number"
                  value={formData.height}
                  onChange={(e) => setFormData({ ...formData, height: e.target.value })}
                  placeholder="Ex. 165"
                />
              </Field>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-bold text-navy-900 mb-1.5">Body build</label>
              <div className="flex flex-wrap gap-2">
                {BODY_BUILDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({ ...prev, bodyBuild: prev.bodyBuild === b ? "" : b }))
                    }
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                      formData.bodyBuild === b
                        ? "bg-brand-600 text-white border-brand-600"
                        : "bg-white text-ink-600 border-line hover:border-brand-600"
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Hair description">
                <Input
                  value={formData.hair}
                  onChange={(e) => setFormData({ ...formData, hair: e.target.value })}
                  placeholder="Ex. Short black wavy hair"
                />
              </Field>
              <Field label="Distinguishing marks">
                <Input
                  value={formData.distinguishingMarks}
                  onChange={(e) =>
                    setFormData({ ...formData, distinguishingMarks: e.target.value })
                  }
                  placeholder="Ex. Mole on left cheek, scar on arm"
                />
              </Field>
            </div>

            <Field label="Last known location">
              <Input
                value={formData.lastSeenLocation}
                onChange={(e) => setFormData({ ...formData, lastSeenLocation: e.target.value })}
                placeholder="Ex. Brgy. Labangon, Cebu City"
                required
              />
            </Field>

            <div className="mb-4">
              <LocationPinPicker
                latitude={formData.latitude}
                longitude={formData.longitude}
                barangay={formData.barangay}
                onSelectLocation={({ latitude, longitude, barangay, locationText }) =>
                  setFormData((prev) => ({
                    ...prev,
                    latitude,
                    longitude,
                    barangay: barangay || prev.barangay,
                    lastSeenLocation: prev.lastSeenLocation || locationText,
                  }))
                }
              />
            </div>

            <Field label="Clothing description">
              <Textarea
                value={formData.clothingDescription}
                onChange={(e) => setFormData({ ...formData, clothingDescription: e.target.value })}
                placeholder="White blouse, blue jeans, wearing eyeglasses..."
                required
              />
            </Field>
          </Card>

          <Card className="p-6">
            <SectionLabel>Last seen details (Step 2 of 3)</SectionLabel>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Date last seen">
                <Input
                  type="date"
                  value={formData.dateMissing}
                  onChange={(e) => setFormData({ ...formData, dateMissing: e.target.value })}
                  required
                />
              </Field>
              <Field label="Time last seen">
                <Input
                  type="time"
                  value={formData.timeMissing}
                  onChange={(e) => setFormData({ ...formData, timeMissing: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Circumstances">
              <Textarea
                value={formData.circumstances}
                onChange={(e) => setFormData({ ...formData, circumstances: e.target.value })}
                placeholder="Left home for the market and did not return..."
              />
            </Field>
          </Card>

          <Card className="p-6">
            <SectionLabel>Your contact information (Step 3 of 3)</SectionLabel>
            <Field label="Your name">
              <Input
                value={formData.reporterName}
                onChange={(e) => setFormData({ ...formData, reporterName: e.target.value })}
                required
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Relationship to missing person">
                <Input
                  value={formData.relationship}
                  onChange={(e) => setFormData({ ...formData, relationship: e.target.value })}
                  required
                />
              </Field>
              <Field label="Contact number">
                <Input
                  value={formData.contactNumber}
                  onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
                  required
                />
              </Field>
            </div>
            <Field label="Barangay of jurisdiction">
              <BarangaySelect
                defaultValue={formData.barangay}
                onChange={(value) => setFormData((f) => ({ ...f, barangay: value }))}
              />
            </Field>
          </Card>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full py-3.5 text-base shadow-button"
            disabled={submitting || needsSignIn}
          >
            {submitting ? "Submitting to Barangay..." : "Submit Report for Verification"}
          </Button>
        </form>
      </div>
    </DashboardShell>
  );
}
