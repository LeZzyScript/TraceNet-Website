"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import { Field, Input, Textarea, Select, FileUpload } from "@/components/ui/Input";
import LocationPinPicker from "@/components/ui/LocationPinPicker";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { submitWebReport } from "@/lib/liveData";
import { isCloudinaryConfigured, uploadPhoto } from "@/lib/cloudinary";
import { validateReportEvidence } from "@/lib/aiMatcher";

const BODY_BUILDS = ["Slim", "Average", "Athletic", "Heavy"];

export default function ReportFoundPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [photoFiles, setPhotoFiles] = useState([]);
  const [formData, setFormData] = useState({
    firstName: "",
    middleName: "",
    lastName: "",
    age: "",
    sex: "Female",
    height: "",
    bodyBuild: "",
    hair: "",
    distinguishingMarks: "",
    eventDate: "",
    eventTime: "",
    location: "",
    barangay: "",
    latitude: 10.321,
    longitude: 123.921,
    description: "",
    shelteredAt: "",
    reporterName: "",
    contactNumber: "",
    reporterBarangay: "",
  });

  function handleAddPhoto(file) {
    if (!file) return;
    setPhotoFiles((prev) => (prev.length >= 3 ? prev : [...prev, file]));
  }

  function handleRemovePhoto(index) {
    setPhotoFiles((prev) => prev.filter((_, i) => i !== index));
  }

  const isGuest = isFirebaseConfigured && !authLoading && (!user || user.isAnonymous);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (!isFirebaseConfigured) {
      router.push("/report-submitted");
      return;
    }

    if (isGuest) {
      if (
        !formData.reporterName.trim() ||
        !formData.contactNumber.trim() ||
        !formData.reporterBarangay.trim()
      ) {
        setError(
          "As a guest reporter, please provide your full name, active contact number, and barangay so officials can verify this sighting."
        );
        return;
      }
      const digits = formData.contactNumber.replace(/\D/g, "");
      if (digits.length < 10) {
        setError("Please enter a valid 10–11 digit Philippine mobile/contact number.");
        return;
      }
    }

    const fullName = [formData.firstName, formData.middleName, formData.lastName]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" ");

    const check = validateReportEvidence({
      isSighting: true,
      name: fullName,
      location: formData.location,
      barangay: formData.barangay,
      photo: photoFiles[0] || null,
      description: formData.description,
    });
    if (!check.valid) {
      setError(check.errorMessage);
      return;
    }

    setSubmitting(true);
    try {
      const photoUrls = [];
      if (photoFiles.length > 0 && isCloudinaryConfigured) {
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

      const fullDesc = [
        formData.description.trim(),
        formData.shelteredAt ? `Sheltered at: ${formData.shelteredAt.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      const { id } = await submitWebReport(
        {
          type: "sighting",
          name: fullName || "Unidentified person",
          firstName: formData.firstName.trim(),
          middleName: formData.middleName.trim(),
          lastName: formData.lastName.trim(),
          age: formData.age,
          sex: formData.sex,
          height: formData.height,
          bodyBuild: formData.bodyBuild,
          hair: formData.hair.trim(),
          distinguishingMarks: formData.distinguishingMarks.trim(),
          eventDate: formData.eventDate || null,
          eventTime: formData.eventTime || null,
          location: formData.location.trim() || `Brgy. ${formData.barangay}, Cebu City`,
          barangay: formData.barangay,
          latitude: formData.latitude,
          longitude: formData.longitude,
          description: fullDesc,
          photoUrl: photoUrls[0] || null,
          photoUrls,
          reporterName: formData.reporterName.trim(),
          contactNumber: formData.contactNumber.trim(),
          reporterBarangay: formData.reporterBarangay.trim(),
        },
        user
      );
      router.push(`/report-submitted?id=${id}`);
    } catch (err) {
      console.error(err);
      setError(
        err?.code === "permission-denied"
          ? "Guest submission was blocked by Firestore security rules. Please enable Anonymous Auth in Firebase Console or sign in to submit."
          : "Could not submit your sighting report. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto">
        <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-1">
          Report a found person
        </h1>
        <p className="text-sm text-ink-500 mb-8">
          Help reunite someone with their family. No live camera capture on
          web — attach an existing photo instead.
        </p>

        {isGuest && (
          <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <strong>Filing as a Guest Reporter:</strong> You can submit a sighting without an
            account, but you must provide your <strong>name, contact number, and barangay</strong>{" "}
            for Barangay/CCPO verification.{" "}
            <Link href="/sign-in" className="font-bold underline">
              Sign in
            </Link>{" "}
            to track and manage your reports.
          </div>
        )}

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <FileUpload
                label={`Upload photos (${photoFiles.length}/3)`}
                fileName={photoFiles.length > 0 ? `${photoFiles.length} photo(s) attached` : undefined}
                onChange={handleAddPhoto}
                hint="Add up to 3 clear photos · JPG or PNG"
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
              <Field label="Last name (if known)">
                <Input
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  placeholder="Leave blank if unknown"
                />
              </Field>
              <Field label="First name (if known)">
                <Input
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  placeholder="Leave blank if unknown"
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
              <Field label="Approximate age">
                <Input
                  type="number"
                  value={formData.age}
                  onChange={(e) => setFormData({ ...formData, age: e.target.value })}
                  placeholder="Ex. 34"
                />
              </Field>
              <Field label="Gender">
                <Select
                  value={formData.sex}
                  onChange={(e) => setFormData({ ...formData, sex: e.target.value })}
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </Select>
              </Field>
              <Field label="Height (cm)">
                <Input
                  type="number"
                  value={formData.height}
                  onChange={(e) => setFormData({ ...formData, height: e.target.value })}
                  placeholder="Ex. 160"
                />
              </Field>
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-900 mb-1.5">Body build</label>
              <div className="flex flex-wrap gap-2">
                {BODY_BUILDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({ ...prev, bodyBuild: prev.bodyBuild === b ? "" : b }))
                    }
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${formData.bodyBuild === b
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

            <div className="grid grid-cols-2 gap-4">
              <Field label="Date of sighting">
                <Input
                  type="date"
                  value={formData.eventDate}
                  onChange={(e) => setFormData({ ...formData, eventDate: e.target.value })}
                />
              </Field>
              <Field label="Time of sighting">
                <Input
                  type="time"
                  value={formData.eventTime}
                  onChange={(e) => setFormData({ ...formData, eventTime: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Location found">
              <Input
                value={formData.location}
                onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                placeholder="Ex. Brgy. Mabolo, Cebu City"
                required
              />
            </Field>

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
                  location: locationText,
                }))
              }
            />

            <Field label="Current condition / clothing / notes">
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Ex. Disoriented, wearing white blouse and blue jeans..."
              />
            </Field>
            <Field label="Currently sheltered at">
              <Input
                value={formData.shelteredAt}
                onChange={(e) => setFormData({ ...formData, shelteredAt: e.target.value })}
                placeholder="Ex. Brgy. Mabolo hall"
              />
            </Field>

            {isGuest && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                  Guest Reporter Verification Details (Required)
                </div>
                <Field label="Your full name">
                  <Input
                    value={formData.reporterName}
                    onChange={(e) => setFormData({ ...formData, reporterName: e.target.value })}
                    placeholder="Ex. Juan Dela Cruz"
                    required
                  />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Active contact number">
                    <Input
                      value={formData.contactNumber}
                      onChange={(e) =>
                        setFormData({ ...formData, contactNumber: e.target.value })
                      }
                      placeholder="Ex. 0917-123-4567"
                      required
                    />
                  </Field>
                  <Field label="Your barangay / address">
                    <Input
                      value={formData.reporterBarangay}
                      onChange={(e) =>
                        setFormData({ ...formData, reporterBarangay: e.target.value })
                      }
                      placeholder="Ex. Brgy. Mabolo, Cebu City"
                      required
                    />
                  </Field>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              className="w-full !mt-6"
              disabled={submitting}
            >
              {submitting
                ? "Submitting report..."
                : isGuest
                  ? "Submit Sighting as Guest"
                  : "Submit report"}
            </Button>
          </form>
        </Card>
      </div>
    </DashboardShell>
  );
}
