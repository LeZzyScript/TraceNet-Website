export default function ServicesCarousel() {
  return (
    <section id="ai-scoring" className="py-16 md:py-24 bg-paper">
      <div className="container-page">
        <div className="max-w-2xl mx-auto text-center mb-12">
          <div className="text-xs font-extrabold uppercase tracking-widest text-teal-600 mb-2">
            AI-Assisted Matching Engine
          </div>
          <h2 className="font-head font-extrabold text-3xl md:text-4xl text-navy-900 mb-3">
            How TraceNet&rsquo;s 80/20 AI Scoring Works
          </h2>
          <p className="text-sm md:text-base text-ink-600 leading-relaxed">
            Every missing person report is compared against incoming sightings using two
            complementary AI models, combined into one transparent confidence score for
            human verification by Barangay and CCPO officials.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6 mb-8">
          <div className="rounded-2xl border border-line bg-white shadow-card p-6 md:p-7 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#1967D2] flex items-center justify-center text-xl">
                📸
              </div>
              <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-blue-50 text-[#1967D2] border border-blue-200">
                80% Weight
              </span>
            </div>
            <h3 className="font-head font-extrabold text-lg text-navy-900">
              DeepFace Facial Recognition (FaceNet512)
            </h3>
            <p className="text-sm text-ink-600 leading-relaxed">
              Extracts a 512-dimensional facial embedding from uploaded photos and measures
              cosine similarity between the missing person and sighted subject, calibrated
              for real-world lighting and camera angles.
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-white shadow-card p-6 md:p-7 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center text-xl">
                📝
              </div>
              <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                20% Weight
              </span>
            </div>
            <h3 className="font-head font-extrabold text-lg text-navy-900">
              Description &amp; Attribute NLP (spaCy)
            </h3>
            <p className="text-sm text-ink-600 leading-relaxed">
              Compares physical descriptors, clothing colors, distinguishing marks, age
              proximity, and Cebu City barangay location across English, Tagalog, and
              Cebuano report notes.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-white shadow-card p-6 md:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-5 mb-6 border-b border-line">
            <div>
              <h3 className="font-head font-extrabold text-base md:text-lg text-navy-900">
                Weighted Score &amp; Likeliness Tiers
              </h3>
              <p className="text-xs text-ink-500 mt-0.5">
                Formula: <span className="font-mono font-bold text-navy-900">Final Score = (0.80 × Face Similarity) + (0.20 × Text Similarity)</span>
              </p>
            </div>
            <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-100 text-ink-700 w-fit">
              Human-in-the-Loop Verification
            </span>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-red-200 bg-red-50/80 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-red-800">Low Likelihood</span>
                <span className="font-mono text-xs font-extrabold text-red-700">&lt; 70%</span>
              </div>
              <p className="text-xs text-red-900/80 leading-relaxed">
                Filtered out automatically and <strong>not saved</strong> as a match report to prevent false alarms.
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-amber-800">Possible Match</span>
                <span className="font-mono text-xs font-extrabold text-amber-700">70% – 84%</span>
              </div>
              <p className="text-xs text-amber-900/80 leading-relaxed">
                Queued for side-by-side human review by Barangay officials and CCPO investigators.
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-emerald-800">High Likelihood</span>
                <span className="font-mono text-xs font-extrabold text-emerald-700">85% – 100%</span>
              </div>
              <p className="text-xs text-emerald-900/80 leading-relaxed">
                Flagged as a strong candidate for immediate FISWG verification and family notification.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
