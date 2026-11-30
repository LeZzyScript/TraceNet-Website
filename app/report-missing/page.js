"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RoleShell from "@/components/RoleShell";
import { Card, SectionLabel } from "@/components/ui/Card";
import { Field, Input, Textarea, Select, FileUpload } from "@/components/ui/Input";
import BarangaySelect from "@/components/ui/BarangaySelect";
import LocationPinPicker from "@/components/ui/LocationPinPicker";
import PhotoPreviewGrid from "@/components/ui/PhotoPreviewGrid";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { submitWebReport } from "@/lib/liveData";
import { isCloudinaryConfigured, uploadPhoto } from "@/lib/cloudinary";
import { validateReportEvidence } from "@/lib/aiMatcher";
import { CEBU_CITY_CENTER, getBarangayCoords } from "@/lib/geo";
import { NameFields, ContactInput } from "@/components/ui/PersonFields";
import {
  AGE_MAX,
  AGE_MIN,
  composeFullName,
  nameParts as profileNameParts,
  sanitizeAgeInput,
  validateAge,
  validateContact,
  validateNameParts,
} from "@/lib/validation";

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
  latitude: CEBU_CITY_CENTER.latitude,
  longitude: CEBU_CITY_CENTER.longitude,
  clothingDescription: "",
  dateMissing: "",
  timeMissing: "",
  circumstances: "",
  reporterFirstName: "",
  reporterMiddleName: "",
  reporterLastName: "",
  relationship: "",
  contactNumber: "",
  barangay: "",
};

export default function ReportMissingPage() {
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [photoFiles, setPhotoFiles] = useState([]);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    if (prefilled || (!user && !profile)) return;
    const profBrgy = profile?.barangay || "";
    const coords = profBrgy ? getBarangayCoords(profBrgy) : null;
    const hasProfileName = profile?.firstName || profile?.lastName || profile?.name;
    const reporter = profileNameParts(hasProfileName ? profile : { name: user?.displayName || "" });
    setFormData((prev) => ({
      ...prev,
      reporterFirstName: prev.reporterFirstName || reporter.firstName,
      reporterMiddleName: prev.reporterMiddleName || reporter.middleName,
      reporterLastName: prev.reporterLastName || reporter.lastName,
      contactNumber: prev.contactNumber || profile?.contactNumber || "",
      barangay: prev.barangay || profBrgy,
      lastSeenLocation:
        prev.lastSeenLocation || (profBrgy ? `Brgy. ${profBrgy}, Cebu City` : ""),
      latitude: !prev.barangay && coords ? coords.latitude : prev.latitude,
      longitude: !prev.barangay && coords ? coords.longitude : prev.longitude,
    }));
    setPrefilled(true);
  }, [user, profile, prefilled]);

  function handleAddPhoto(file) {
    if (!file) return;
    setPhotoFiles((prev) => (prev.length >= 3 ? prev : [...prev, file]));
  }

  function handleRemovePhoto(index) {
    setPhotoFiles((prev) => prev.filter((_, i) => i !== index));
  }

  const isGuest = !authLoading && (!user || user.isAnonymous);

  function getFullName() {
    return composeFullName(formData);
  }

  function getReporterParts() {
    return {
      firstName: formData.reporterFirstName,
      middleName: formData.reporterMiddleName,
      lastName: formData.reporterLastName,
    };
  }

  function handleReviewSubmit(e) {
    e.preventDefault();
    setError("");

    if (!isFirebaseConfigured) {
      setError("Report submission is unavailable until Firebase is configured on this deployment.");
      return;
    }
    const personError = validateNameParts(formData, { label: "Missing person's" });
    if (personError) {
      setError(personError);
      return;
    }
    const ageError = validateAge(formData.age, { required: true, label: "Age" });
    if (ageError) {
      setError(ageError);
      return;
    }
    const reporterError = validateNameParts(getReporterParts(), { label: "Your" });
    if (reporterError) {
      setError(reporterError);
      return;
    }
    const contactError = validateContact(formData.contactNumber);
    if (contactError) {
      setError(contactError);
      return;
    }
    if (isGuest && !privacyConsent) {
      setError("Please agree to the Data Privacy Act (RA 10173) consent notice to submit as a guest.");
      return;
    }
    if (!formData.barangay.trim()) {
      setError("Please select the barangay of jurisdiction so officials can verify this report.");
      return;
    }

    const fullName = getFullName();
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

    setConfirmOpen(true);
  }

  async function handleConfirmSubmit() {
    setError("");
    setSubmitting(true);
    try {
      const fullName = getFullName();
      const photoUrls = [];
      if (photoFiles.length > 0 && isCloudinaryConfigured) {
        const results = await Promise.allSettled(photoFiles.map((f) => uploadPhoto(f)));
        for (const r of results) {
          if (r.status === "fulfilled" && r.value) photoUrls.push(r.value);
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
          location: formData.lastSeenLocation.trim(),
          latitude: formData.latitude,
          longitude: formData.longitude,
          description: formData.clothingDescription.trim(),
          photoUrl: photoUrls[0] || null,
          photoUrls,
          reporterName: composeFullName(getReporterParts()),
          reporterFirstName: formData.reporterFirstName.trim(),
          reporterMiddleName: formData.reporterMiddleName.trim(),
          reporterLastName: formData.reporterLastName.trim(),
          contactNumber: formData.contactNumber.trim(),
          relationship: formData.relationship.trim(),
          eventDate: formData.dateMissing || null,
          eventTime: formData.timeMissing || null,
          dateMissing: formData.dateMissing,
          timeMissing: formData.timeMissing,
          circumstances: formData.circumstances.trim(),
          barangay: formData.barangay.trim(),
        },
        user
      );
      setConfirmOpen(false);
      router.push(`/report-submitted?id=${id}`);
    } catch (err) {
      setConfirmOpen(false);
      setError(
        err?.code === "tracenet/invalid-input"
          ? err.message
          : err?.code === "permission-denied"
          ? "Submission was blocked by the database rules. Please contact support."
          : "Could not submit your report. Please check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <RoleShell
      barangayNav="reports"
      title="Report a Missing Person"
      subtitle="Submit a citizen or walk-in official missing person report"
    >
      <div className="max-w-2xl mx-auto">
        <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-1">
          Report a missing person
        </h1>
        <p className="text-sm text-ink-500 mb-8">
          Fill in as much detail as you can — once submitted, your barangay verifies
          the report before AI matching and CCPO coordination begin.
        </p>

        <form onSubmit={handleReviewSubmit} className="space-y-8">
          <Card className="p-6">
            <SectionLabel>Person details (Step 1 of 3)</SectionLabel>
            <div className="mb-4">
              <FileUpload
                label={`Upload recent photo(s) (${photoFiles.length}/3)`}
                fileName={photoFiles.length > 0 ? `${photoFiles.length} photo(s) attached` : undefined}
                onChange={handleAddPhoto}
                hint="Add 1–3 clear front-facing photos for AI facial matching · JPG or PNG"
              />
              <PhotoPreviewGrid files={photoFiles} onRemove={handleRemovePhoto} />
            </div>

            <NameFields
              idPrefix="missing"
              value={formData}
              onChange={(parts) => setFormData((f) => ({ ...f, ...parts }))}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Age (1–100)">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={AGE_MIN}
                  max={AGE_MAX}
                  step="1"
                  value={formData.age}
                  onChange={(e) => setFormData({ ...formData, age: sanitizeAgeInput(e.target.value) })}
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
                  min="30"
                  max="250"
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
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
              <BarangaySelect
                value={formData.barangay}
                placeholder="Start typing a barangay..."
                required
                onChange={(val) =>
                  setFormData((prev) => ({
                    ...prev,
                    barangay: val,
                    lastSeenLocation: val.trim() ? `Brgy. ${val.trim()}, Cebu City` : "",
                  }))
                }
                onSelect={(selectedBrgy) => {
                  const coords = getBarangayCoords(selectedBrgy);
                  setFormData((prev) => ({
                    ...prev,
                    barangay: selectedBrgy,
                    latitude: coords ? coords.latitude : prev.latitude,
                    longitude: coords ? coords.longitude : prev.longitude,
                    lastSeenLocation: `Brgy. ${selectedBrgy}, Cebu City`,
                  }));
                }}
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
                    lastSeenLocation: locationText,
                  }))
                }
              />
            </div>

            <Field label="Clothing & physical description">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            <NameFields
              idPrefix="reporter"
              value={getReporterParts()}
              onChange={(parts) =>
                setFormData((f) => ({
                  ...f,
                  reporterFirstName: parts.firstName,
                  reporterMiddleName: parts.middleName,
                  reporterLastName: parts.lastName,
                }))
              }
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Relationship to missing person">
                <Input
                  value={formData.relationship}
                  onChange={(e) => setFormData({ ...formData, relationship: e.target.value })}
                  placeholder="Ex. Mother, Sibling, Guardian"
                  required
                />
              </Field>
              <ContactInput
                id="reporter-contact"
                label="Contact number"
                required
                value={formData.contactNumber}
                onChange={(v) => setFormData((f) => ({ ...f, contactNumber: v }))}
              />
            </div>
            <Field label="Barangay of jurisdiction">
              <BarangaySelect
                value={formData.barangay}
                onChange={(value) => setFormData((f) => ({ ...f, barangay: value }))}
                onSelect={(selectedBrgy) => {
                  const coords = getBarangayCoords(selectedBrgy);
                  setFormData((prev) => ({
                    ...prev,
                    barangay: selectedBrgy,
                    latitude: coords ? coords.latitude : prev.latitude,
                    longitude: coords ? coords.longitude : prev.longitude,
                    lastSeenLocation: `Brgy. ${selectedBrgy}, Cebu City`,
                  }));
                }}
              />
            </Field>
          </Card>

          {isGuest && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-navy-900 leading-relaxed">
              <strong>Guest Reporting Enabled:</strong> You can file a missing person report without
              an account. Please complete your personal &amp; contact details in Step 3 so Barangay
              and CCPO officials can verify the report and reach you.
            </div>
          )}

          {isGuest && (
            <label className="flex items-start gap-2.5 text-xs text-ink-600 cursor-pointer leading-relaxed bg-white border border-line rounded-lg p-4">
              <input
                type="checkbox"
                checked={privacyConsent}
                onChange={(e) => setPrivacyConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-line text-brand-600 shrink-0"
              />
              <span>
                I consent to the processing of my personal contact information and submitted report
                strictly for missing-person identification and coordination under the{" "}
                <strong>Data Privacy Act of 2012 (RA 10173)</strong>.
              </span>
            </label>
          )}

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full py-3.5 text-base shadow-button"
            disabled={submitting}
          >
            Review &amp; Confirm Report
          </Button>
        </form>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-line shadow-xl space-y-4">
            <div>
              <h3 className="font-head font-extrabold text-base text-navy-900">
                Confirm Missing Person Report Details
              </h3>
              <p className="text-xs text-ink-500 mt-0.5">
                Verify all details below before submitting to Barangay {formData.barangay} for
                verification.
              </p>
            </div>
            <div className="rounded-lg border border-line bg-paper p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Missing Person</span>
                <span className="font-bold text-navy-900 text-right">
                  {getFullName()} ({formData.age} · {formData.gender})
                </span>
              </div>
              <div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-400">Photos Attached</span>
                  <span className="font-bold text-navy-900">{photoFiles.length} photo(s)</span>
                </div>
                <PhotoPreviewGrid files={photoFiles} compact />
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Last Known Location</span>
                <span className="font-bold text-navy-900 text-right">{formData.lastSeenLocation}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Barangay</span>
                <span className="font-bold text-navy-900">Brgy. {formData.barangay}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Date Last Seen</span>
                <span className="font-bold text-navy-900">
                  {formData.dateMissing}
                  {formData.timeMissing ? ` · ${formData.timeMissing}` : ""}
                </span>
              </div>
              <div className="pt-1.5 border-t border-dashed border-line">
                <div className="text-ink-400 mb-0.5">Description</div>
                <div className="font-semibold text-navy-900">{formData.clothingDescription}</div>
              </div>
              <div className="flex justify-between gap-2 pt-1.5 border-t border-dashed border-line">
                <span className="text-ink-400">Reporter</span>
                <span className="font-bold text-navy-900 text-right">
                  {composeFullName(getReporterParts())} ({formData.contactNumber})
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
                className="px-4 py-2 rounded-md border border-line text-xs font-bold text-ink-600 cursor-pointer"
              >
                Edit Form
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                disabled={submitting}
                className="px-4 py-2 rounded-md bg-brand-600 text-white text-xs font-bold cursor-pointer"
              >
                {submitting ? "Submitting..." : "Confirm & Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </RoleShell>
  );
}
