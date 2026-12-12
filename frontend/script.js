const toLocalDateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const pageLoader = document.querySelector("#page-loader");
if (pageLoader) {
  const loadingButterfly = pageLoader.querySelector(".page-loader-butterfly");
  const pageContent = [...document.body.children].filter((element) => element !== pageLoader);
  const previousRootOverflow = document.documentElement.style.overflow;
  const navigationEntry = performance.getEntriesByType("navigation")[0];
  const loadingStartedAt = navigationEntry ? navigationEntry.startTime : performance.now();
  const minimumLoadingDuration = document.body.classList.contains("home-page") ? 3000 : 2000;
  const butterflyFlightDuration = 1100;
  const loaderFadeDuration = 300;
  const targetButterflySelector = ".hero-visual .butterfly-flight-one, .story-hero-visual .butterfly-flight-one, .packages-hero .packages-butterfly-one, .investor-hero .packages-butterfly-one";
  let handoffScheduled = false;

  pageContent.forEach((element) => element.setAttribute("inert", ""));
  document.documentElement.style.overflow = "hidden";

  const removeLoader = (homeButterfly = null, originalButterflyStyles = null) => {
    const finish = (event) => {
      if (event.propertyName !== "opacity") return;
      pageLoader.removeEventListener("transitionend", finish);
      if (homeButterfly && originalButterflyStyles) {
        homeButterfly.style.animationPlayState = originalButterflyStyles.animationPlayState;
        homeButterfly.style.transition = originalButterflyStyles.transition;
        homeButterfly.style.opacity = originalButterflyStyles.opacity;
      }
      pageContent.forEach((element) => element.removeAttribute("inert"));
      document.documentElement.style.overflow = previousRootOverflow;
      document.body.classList.remove("page-loader-active");
      document.body.setAttribute("aria-busy", "false");
      pageLoader.remove();
    };

    pageLoader.addEventListener("transitionend", finish);
    pageLoader.classList.add("is-fading");
  };

  const beginHandoff = () => {
    const targetButterfly = document.querySelector(targetButterflySelector);

    if (!targetButterfly) {
      removeLoader();
      return;
    }

    const originalButterflyStyles = {
      animationPlayState: targetButterfly.style.animationPlayState,
      transition: targetButterfly.style.transition,
      opacity: targetButterfly.style.opacity,
    };
    targetButterfly.style.animationPlayState = "paused";
    const targetBounds = targetButterfly.getBoundingClientRect();
    const targetStyle = getComputedStyle(targetButterfly);
    const targetTransform = new DOMMatrixReadOnly(targetStyle.transform);
    const targetScale = Math.hypot(targetTransform.a, targetTransform.b);
    const targetRotation = Math.atan2(targetTransform.b, targetTransform.a) * (180 / Math.PI);
    const horizontalTravel = targetBounds.left + targetBounds.width / 2 - window.innerWidth / 2;
    const verticalTravel = targetBounds.top + targetBounds.height / 2 - window.innerHeight / 2;
    const targetWidthScale = Number.parseFloat(targetStyle.width) / Number.parseFloat(getComputedStyle(loadingButterfly).width);
    const finalScale = targetWidthScale * targetScale;

    targetButterfly.style.transition = "none";
    targetButterfly.style.opacity = "0";
    const revealPage = (event) => {
      if (event.propertyName !== "transform") return;
      loadingButterfly.removeEventListener("transitionend", revealPage);
      targetButterfly.style.opacity = "1";
      removeLoader(targetButterfly, originalButterflyStyles);
    };
    loadingButterfly.addEventListener("transitionend", revealPage);

    requestAnimationFrame(() => {
      loadingButterfly.style.transform = `translate(calc(-50% + ${horizontalTravel}px), calc(-50% + ${verticalTravel}px)) rotate(${targetRotation}deg) scale(${finalScale})`;
    });
  };

  const scheduleHandoff = () => {
    if (handoffScheduled) return;
    handoffScheduled = true;
    const flightDuration = document.querySelector(targetButterflySelector) ? butterflyFlightDuration : 0;
    const outroDuration = flightDuration + loaderFadeDuration;
    const elapsedLoadingTime = performance.now() - loadingStartedAt;
    const remainingLoadingTime = Math.max(0, minimumLoadingDuration - outroDuration - elapsedLoadingTime);
    window.setTimeout(beginHandoff, remainingLoadingTime);
  };

  if (document.readyState === "complete") scheduleHandoff();
  else window.addEventListener("load", scheduleHandoff, { once: true });
}

const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");

if (menuToggle && primaryNav) {
  menuToggle.addEventListener("click", () => {
    const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isExpanded));
    primaryNav.classList.toggle("is-open", !isExpanded);
  });

  primaryNav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      menuToggle.setAttribute("aria-expanded", "false");
      primaryNav.classList.remove("is-open");
    });
  });
}

const year = document.querySelector("#year");
if (year) year.textContent = new Date().getFullYear();

const scrollProgress = document.createElement("div");
scrollProgress.className = "scroll-progress";
scrollProgress.setAttribute("aria-hidden", "true");
document.body.prepend(scrollProgress);

const parallaxImages = document.querySelectorAll(
  ".featured-image > img, .mihiraviye-photo img, .portfolio-photo img",
);
const activeSectionLinks = [...document.querySelectorAll(
  ".primary-nav a[href^='#'], .package-jump-links a[href^='#']",
)]
  .map((link) => ({ link, section: document.getElementById(link.hash.slice(1)) }))
  .filter(({ section }) => section);
const interactiveButterflies = [...document.querySelectorAll(".butterfly-flight, .packages-butterfly")];
const butterflyImages = document.querySelectorAll(".butterfly-flight img, .packages-butterfly img");
if (butterflyImages.length) {
  const randomizeButterflyFlapping = async () => {
    const response = await fetch(butterflyImages[0].src);
    if (!response.ok) throw new Error(`Butterfly artwork request failed with HTTP ${response.status}.`);
    const artwork = await response.text();
    const parsedArtwork = new DOMParser().parseFromString(artwork, "image/svg+xml");
    if (parsedArtwork.querySelector("parsererror") || parsedArtwork.documentElement.localName !== "svg") {
      throw new Error("Butterfly artwork could not be parsed as SVG.");
    }

    [...butterflyImages].forEach((image, index) => {
      const svg = document.importNode(parsedArtwork.documentElement, true);
      const ids = new Map(
        [...svg.querySelectorAll("[id]")].map((element) => [element.id, `butterfly-${index}-${element.id}`]),
      );
      [svg, ...svg.querySelectorAll("*")].forEach((element) => {
        if (element.id) element.id = ids.get(element.id);
        [...element.attributes].forEach((attribute) => {
          attribute.value = attribute.value.replace(/url\(#([^)]+)\)/g, (reference, id) => `url(#${ids.get(id) || id})`);
        });
      });

      const duration = 0.48 + Math.random() * 0.26;
      const phase = Math.random() * duration;
      svg.querySelectorAll("animateTransform").forEach((animation, wingIndex) => {
        animation.setAttribute("dur", `${duration.toFixed(3)}s`);
        animation.setAttribute("begin", `${(phase + wingIndex * 0.025).toFixed(3)}s`);
      });
      svg.setAttribute("class", "butterfly-art");
      svg.setAttribute("aria-hidden", "true");
      image.replaceWith(svg);
    });
  };
  randomizeButterflyFlapping().catch((error) => {
    console.error("Butterfly wing animations could not be randomized.", error);
  });
}
let butterflyPointer = null;
let butterflyResponsePending = false;
let butterflyTouchResetTimer;
let butterflyWindResetTimer;
let butterflyWindX = 0;
let butterflyWindY = 0;
let previousScrollY = window.scrollY;
const updateButterflyResponses = () => {
  if (!interactiveButterflies.length || butterflyResponsePending) return;
  butterflyResponsePending = true;
  requestAnimationFrame(() => {
    interactiveButterflies.forEach((butterfly, index) => {
      const bounds = butterfly.getBoundingClientRect();
      let offsetX = butterflyWindX * (index % 2 ? -1 : 1);
      let offsetY = butterflyWindY * (index % 3 === 0 ? 1 : 0.72);
      if (butterflyPointer) {
        const distanceX = bounds.left + bounds.width / 2 - butterflyPointer.x;
        const distanceY = bounds.top + bounds.height / 2 - butterflyPointer.y;
        const distance = Math.hypot(distanceX, distanceY);
        if (distance < butterflyPointer.radius) {
          const force = butterflyPointer.strength * (1 - distance / butterflyPointer.radius) ** 2;
          const angle = distance > 0 ? Math.atan2(distanceY, distanceX) : index * 2.4;
          offsetX += Math.cos(angle) * force;
          offsetY += Math.sin(angle) * force;
        }
      }
      butterfly.style.setProperty("--reaction-x", `${offsetX.toFixed(1)}px`);
      butterfly.style.setProperty("--reaction-y", `${offsetY.toFixed(1)}px`);
    });
    butterflyResponsePending = false;
  });
};
const clearButterflyPointer = () => {
  butterflyPointer = null;
  updateButterflyResponses();
};
const updateButterflyWind = () => {
  const scrollY = window.scrollY;
  const delta = Math.max(-120, Math.min(120, scrollY - previousScrollY));
  previousScrollY = scrollY;
  if (!interactiveButterflies.length || delta === 0) return;
  butterflyWindX = delta * 0.055;
  butterflyWindY = delta * -0.13;
  updateButterflyResponses();
  window.clearTimeout(butterflyWindResetTimer);
  butterflyWindResetTimer = window.setTimeout(() => {
    butterflyWindX = 0;
    butterflyWindY = 0;
    updateButterflyResponses();
  }, 220);
};
if (interactiveButterflies.length) {
  window.addEventListener(
    "pointermove",
    (event) => {
      if (pageLoader && pageLoader.isConnected) return;
      if (event.pointerType === "mouse") {
        butterflyPointer = { x: event.clientX, y: event.clientY, radius: 250, strength: 22 };
      } else if (butterflyPointer) {
        butterflyPointer.x = event.clientX;
        butterflyPointer.y = event.clientY;
        window.clearTimeout(butterflyTouchResetTimer);
        butterflyTouchResetTimer = window.setTimeout(clearButterflyPointer, 800);
      }
      updateButterflyResponses();
    },
    { passive: true },
  );
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (pageLoader && pageLoader.isConnected) return;
      if (event.pointerType === "mouse") return;
      butterflyPointer = { x: event.clientX, y: event.clientY, radius: 290, strength: 46 };
      window.clearTimeout(butterflyTouchResetTimer);
      butterflyTouchResetTimer = window.setTimeout(clearButterflyPointer, 800);
      updateButterflyResponses();
    },
    { passive: true },
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (pageLoader && pageLoader.isConnected) return;
      if (event.pointerType === "mouse") return;
      window.clearTimeout(butterflyTouchResetTimer);
      butterflyTouchResetTimer = window.setTimeout(clearButterflyPointer, 500);
    },
    { passive: true },
  );
  window.addEventListener("pointercancel", clearButterflyPointer, { passive: true });
  window.addEventListener("pointerleave", clearButterflyPointer, { passive: true });
  window.addEventListener("blur", clearButterflyPointer);
}
let scrollUpdatePending = false;
const updateScrollProgress = () => {
  if (scrollUpdatePending) return;
  scrollUpdatePending = true;
  requestAnimationFrame(() => {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollableHeight > 0 ? window.scrollY / scrollableHeight : 0;
    scrollProgress.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;

    const activeLine = window.innerHeight * 0.4;
    let activeSectionLink = null;
    activeSectionLinks.forEach(({ link, section }) => {
      const bounds = section.getBoundingClientRect();
      if (bounds.top <= activeLine && bounds.bottom > activeLine) {
        activeSectionLink = link;
      }
    });
    activeSectionLinks.forEach(({ link }) => {
      if (link === activeSectionLink) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });

    if (window.matchMedia("(min-width: 651px)").matches) {
      parallaxImages.forEach((image) => {
        const bounds = image.parentElement.getBoundingClientRect();
        const distanceFromCenter = (bounds.top + bounds.height / 2 - window.innerHeight / 2) / window.innerHeight;
        const drift = Math.max(-14, Math.min(14, -distanceFromCenter * 18));
        image.style.setProperty("--scroll-drift", `${drift.toFixed(1)}px`);
      });
    } else {
      parallaxImages.forEach((image) => image.style.removeProperty("--scroll-drift"));
    }

    scrollUpdatePending = false;
  });
};

window.addEventListener("scroll", () => {
  updateScrollProgress();
  updateButterflyWind();
}, { passive: true });
window.addEventListener("resize", () => {
  updateScrollProgress();
  updateButterflyResponses();
});
updateScrollProgress();
const countElements = document.querySelectorAll("[data-count-value]");
const formatNumber = new Intl.NumberFormat("en");
const animateCount = (element) => {
  const target = Number(element.dataset.countValue);
  if (!Number.isFinite(target)) return;
  const duration = 1100;
  const start = performance.now();
  const update = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - progress) ** 4;
    element.textContent = formatNumber.format(Math.round(target * eased));
    if (progress < 1) requestAnimationFrame(update);
  };
  requestAnimationFrame(update);
};

if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 },
  );
  document.documentElement.classList.add("reveal-ready");
  document.querySelectorAll(".reveal").forEach((element, index) => {
    element.style.setProperty("--reveal-delay", `${(index % 4) * 70}ms`);
    revealObserver.observe(element);
  });

  document
    .querySelectorAll(".service-grid, .mihiraviye-photo-grid, .past-events-photo-grid, .package-grid")
    .forEach((grid) => {
      grid.querySelectorAll(".reveal").forEach((element, index) => {
        element.style.setProperty("--reveal-delay", `${(index % 4) * 85}ms`);
      });
    });

  const countObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          animateCount(entry.target);
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.65 },
  );
  countElements.forEach((element) => countObserver.observe(element));

} else {
  document.querySelectorAll(".reveal").forEach((element) => element.classList.add("is-visible"));
  countElements.forEach(animateCount);
}

let turnstileConfigPromise;
let turnstileScriptPromise;

const loadTurnstile = async () => {
  if (window.turnstile) return;
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Spam protection could not be loaded."));
      document.head.append(script);
    });
  }
  await turnstileScriptPromise;
};

const loadTurnstileConfig = async () => {
  if (!turnstileConfigPromise) {
    turnstileConfigPromise = fetch("/api/security-config")
      .then(async (response) => {
        let config;
        try {
          config = await response.json();
        } catch {
          throw new Error("Spam protection configuration could not be loaded.");
        }
        if (!response.ok) throw new Error(config.error || "Spam protection configuration could not be loaded.");
        if (!config.turnstileEnabled || typeof config.siteKey !== "string") {
          throw new Error("Online forms are temporarily unavailable. Please contact Dream Events by email.");
        }
        return config;
      });
  }
  return turnstileConfigPromise;
};

const setupTurnstile = (form, canSubmit = () => true) => {
  const widget = form.querySelector("[data-turnstile]");
  const tokenField = form.querySelector('[name="turnstile_token"]');
  const status = form.querySelector(".turnstile-status");
  const fallback = form.querySelector(".turnstile-fallback");
  const submitButton = form.querySelector('button[type="submit"]');
  let widgetId = null;
  const updateSubmitButton = () => {
    submitButton.disabled = !tokenField.value || !form.checkValidity() || !canSubmit();
  };
  const setStatus = (message, isError = false) => {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  };
  const reset = () => {
    tokenField.value = "";
    updateSubmitButton();
    if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
    setStatus("Please complete the spam-protection check.");
  };

  submitButton.disabled = true;
  form.addEventListener("input", updateSubmitButton);
  form.addEventListener("change", updateSubmitButton);

  loadTurnstileConfig()
    .then(async ({ siteKey }) => {
      await loadTurnstile();
      widgetId = window.turnstile.render(widget, {
        sitekey: siteKey,
        action: widget.dataset.action,
        callback: (token) => {
          tokenField.value = token;
          if (fallback) fallback.hidden = true;
          setStatus("");
          updateSubmitButton();
        },
        "expired-callback": () => {
          tokenField.value = "";
          setStatus("The check expired. Please complete it again.");
          updateSubmitButton();
        },
        "error-callback": () => {
          tokenField.value = "";
          setStatus("Spam protection is unavailable. Please refresh the page and try again.", true);
          if (fallback) fallback.hidden = false;
          updateSubmitButton();
        },
      });
    })
    .catch((error) => {
      setStatus(error instanceof Error ? error.message : "Spam protection is unavailable.", true);
      if (fallback) fallback.hidden = false;
    });

  return { reset, updateSubmitButton };
};

const reservationForm = document.querySelector("#reservation-form");
if (reservationForm) {
  const packageDetails = {
    executive: { name: "The Executive", category: "Corporate events" },
    "corporate-pinnacle": { name: "The Corporate Pinnacle", category: "Corporate events" },
    "enterprise-elite": { name: "The Enterprise Elite", category: "Corporate events" },
    "intimate-romance": { name: "The Intimate Romance", category: "Weddings" },
    "classic-elegance": { name: "The Classic Elegance", category: "Weddings" },
    "royal-dream": { name: "The Royal Dream", category: "Weddings" },
    "indie-showcase-stage": { name: "The Indie Showcase Stage", category: "Concerts & festivals" },
    "concert-horizon": { name: "The Concert Horizon", category: "Concerts & festivals" },
    "mega-arena-production": { name: "The Mega Arena Production", category: "Concerts & festivals" },
  };
  const packageKey = new URLSearchParams(window.location.search).get("package");
  const selectedPackage = Object.prototype.hasOwnProperty.call(packageDetails, packageKey)
    ? packageDetails[packageKey]
    : null;
  const packageName = document.querySelector("#selected-package-name");
  const packageCategory = document.querySelector("#selected-package-category");
  const packageField = document.querySelector("#reservation-package");
  const categoryField = document.querySelector("#reservation-category");
  const submitButton = reservationForm.querySelector('button[type="submit"]');
  const status = document.querySelector("#reservation-status");
  const eventStartDate = reservationForm.querySelector('[name="event_start_date"]');
  const eventEndDate = reservationForm.querySelector('[name="event_end_date"]');
  const turnstile = setupTurnstile(reservationForm, () => Boolean(selectedPackage));
  const today = toLocalDateKey(new Date());
  eventStartDate.min = today;
  eventEndDate.min = today;

  const updateEventDateRange = () => {
    eventEndDate.min = eventStartDate.value;
    eventEndDate.setCustomValidity(
      eventEndDate.value && eventEndDate.value < eventStartDate.value
        ? "End date must be on or after the start date."
        : "",
    );
  };
  eventStartDate.addEventListener("input", updateEventDateRange);
  eventEndDate.addEventListener("input", updateEventDateRange);

  if (selectedPackage) {
    packageName.textContent = selectedPackage.name;
    packageCategory.textContent = selectedPackage.category;
    packageField.value = packageKey;
    categoryField.value = selectedPackage.category;
  } else {
    packageName.textContent = "Choose a package from our packages page to continue.";
  }

  reservationForm.addEventListener("submit", (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    status.textContent = "Sending your package enquiry…";
    status.hidden = false;

    fetch(reservationForm.action, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(Object.fromEntries(new FormData(reservationForm))),
    })
      .then(async (response) => {
        let result;
        try {
          result = await response.json();
        } catch {
          result = null;
        }

        if (!response.ok) {
          throw new Error(
            result && typeof result.error === "string"
              ? result.error
              : `Unable to send your request (HTTP ${response.status}). Please try again.`,
          );
        }
        if (!result || !["sent", "saved_notification_failed"].includes(result.status)) {
          throw new Error("The enquiry service returned an unexpected response. Please try again.");
        }
        window.location.assign(
          result.status === "saved_notification_failed"
            ? "/reservation-success?notification=unavailable"
            : "/reservation-success",
        );
      })
      .catch((error) => {
        status.textContent =
          error instanceof Error
            ? error.message
            : "Unable to send your request. Please try again.";
        turnstile.reset();
      });
  });
}

const notificationWarning = document.querySelector("#reservation-notification-warning");
if (notificationWarning && new URLSearchParams(window.location.search).get("notification") === "unavailable") {
  notificationWarning.textContent =
    "Your enquiry was saved, but email confirmation is temporarily unavailable. Please contact dreammakerofc@gmail.com if your enquiry is urgent.";
  notificationWarning.hidden = false;
}

document.querySelectorAll("#event-inquiry-form, #sponsor-inquiry-form").forEach((form) => {
  const status = form.querySelector(".inquiry-status");
  const submitButton = form.querySelector('button[type="submit"]');
  const turnstile = setupTurnstile(form);
  const preferredDate = form.querySelector('[name="preferred_date"]');
  if (preferredDate) preferredDate.min = toLocalDateKey(new Date());

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    status.hidden = false;
    status.classList.remove("is-error");
    status.textContent = "Sending your inquiry…";
    try {
      const response = await fetch("/api/inquiry", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      let result;
      try {
        result = await response.json();
      } catch {
        result = null;
      }
      if (!response.ok || !result || !["received", "saved_notification_failed"].includes(result.status)) {
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : `Unable to send your inquiry (HTTP ${response.status}). Please try again.`,
        );
      }
      status.textContent = result.message;
      form.reset();
      turnstile.reset();
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : "Unable to send your inquiry. Please try again.";
      status.classList.add("is-error");
      turnstile.reset();
    } finally {
      turnstile.updateSubmitButton();
    }
  });
});

const portfolioFilters = document.querySelectorAll("[data-portfolio-filter]");
const portfolioItems = document.querySelectorAll(".past-events-photo-grid [data-category]");
portfolioFilters.forEach((filter) => {
  filter.addEventListener("click", () => {
    const category = filter.dataset.portfolioFilter;
    portfolioFilters.forEach((button) => {
      button.setAttribute("aria-pressed", String(button === filter));
    });
    portfolioItems.forEach((item) => {
      item.hidden = category !== "all" && item.dataset.category !== category;
    });
  });
});

const eventCalendar = document.querySelector("#event-calendar");
if (eventCalendar) {
  const eventSection = document.querySelector("#upcoming-events");
  const eventSectionLinks = document.querySelectorAll('a[href="#upcoming-events"]');
  const calendarDisclosure = document.querySelector("#event-calendar-disclosure");
  const monthLabel = document.querySelector("#calendar-month");
  const eventList = document.querySelector("#event-list");
  const previousMonth = document.querySelector("#calendar-previous");
  const nextMonth = document.querySelector("#calendar-next");
  const todayValue = new Date();
  const todayKey = toLocalDateKey(todayValue);
  let visibleMonth = new Date(todayValue.getFullYear(), todayValue.getMonth(), 1);
  let selectedDate = null;
  let upcomingEvents = [];

  const getEventDate = (event) => {
    const [yearValue, monthValue, dayValue] = event.event_date.split("-").map(Number);
    return new Date(yearValue, monthValue - 1, dayValue);
  };
  const formatEventDate = (date) =>
    new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(date);

  const renderEventList = () => {
    const visibleEvents = upcomingEvents.filter((event) => {
      if (!calendarDisclosure.open) return true;
      const date = getEventDate(event);
      return date.getFullYear() === visibleMonth.getFullYear() &&
        date.getMonth() === visibleMonth.getMonth() &&
        (!selectedDate || event.event_date === selectedDate);
    });
    eventList.replaceChildren();
    if (!visibleEvents.length) {
      if (!upcomingEvents.length) return;
      const empty = document.createElement("p");
      empty.className = "event-empty";
      empty.textContent = selectedDate ? "No event is scheduled for this date." : "No published events this month.";
      eventList.append(empty);
      return;
    }

    visibleEvents.forEach((event) => {
      const card = document.createElement("article");
      card.className = "event-card";
      const date = getEventDate(event);
      const dateLabel = document.createElement("p");
      dateLabel.className = "event-card-date";
      dateLabel.textContent = formatEventDate(date);
      const heading = document.createElement("h3");
      heading.textContent = event.title;
      const details = document.createElement("p");
      details.textContent = `${event.category} · ${event.venue}`;
      const description = document.createElement("p");
      description.textContent = event.description;
      card.append(dateLabel, heading, details, description);
      if (event.image_url) {
        const image = document.createElement("img");
        image.src = event.image_url;
        image.alt = "";
        image.width = 640;
        image.height = 360;
        image.loading = "lazy";
        image.decoding = "async";
        card.prepend(image);
      }
      if (event.ticket_url) {
        const link = document.createElement("a");
        link.href = event.ticket_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Event details";
        card.append(link);
      }
      eventList.append(card);
    });
  };

  const renderCalendar = () => {
    const yearValue = visibleMonth.getFullYear();
    const monthValue = visibleMonth.getMonth();
    monthLabel.textContent = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(visibleMonth);
    eventCalendar.replaceChildren();
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach((day) => {
      const weekday = document.createElement("span");
      weekday.className = "calendar-weekday";
      weekday.textContent = day;
      eventCalendar.append(weekday);
    });

    const firstWeekday = new Date(yearValue, monthValue, 1).getDay();
    const daysThisMonth = new Date(yearValue, monthValue + 1, 0).getDate();
    for (let blank = 0; blank < firstWeekday; blank += 1) {
      const spacer = document.createElement("span");
      spacer.className = "calendar-day calendar-day-empty";
      spacer.setAttribute("aria-hidden", "true");
      eventCalendar.append(spacer);
    }
    for (let day = 1; day <= daysThisMonth; day += 1) {
      const dateKey = `${yearValue}-${String(monthValue + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const eventCount = upcomingEvents.filter((event) => event.event_date === dateKey).length;
      const dayButton = document.createElement("button");
      dayButton.type = "button";
      dayButton.className = "calendar-day";
      dayButton.dataset.dateKey = dateKey;
      dayButton.textContent = String(day);
      dayButton.setAttribute("aria-pressed", String(dateKey === selectedDate));
      dayButton.setAttribute("aria-label", `${formatEventDate(new Date(yearValue, monthValue, day))}${eventCount ? `, ${eventCount} event${eventCount > 1 ? "s" : ""}` : ""}`);
      if (dateKey === todayKey) dayButton.classList.add("is-today");
      if (dateKey === selectedDate) dayButton.classList.add("is-selected");
      if (eventCount) {
        dayButton.classList.add("has-event");
        dayButton.title = `${eventCount} upcoming event${eventCount > 1 ? "s" : ""}`;
      }
      dayButton.addEventListener("click", () => {
        selectedDate = selectedDate === dateKey ? null : dateKey;
        renderCalendar();
        eventCalendar.querySelector(`[data-date-key="${dateKey}"]`).focus();
        renderEventList();
      });
      eventCalendar.append(dayButton);
    }
    previousMonth.disabled =
      visibleMonth.getFullYear() === todayValue.getFullYear() && visibleMonth.getMonth() === todayValue.getMonth();
    renderEventList();
  };

  previousMonth.addEventListener("click", () => {
    visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
    selectedDate = null;
    renderCalendar();
  });
  nextMonth.addEventListener("click", () => {
    visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
    selectedDate = null;
    renderCalendar();
  });
  eventList.hidden = true;
  calendarDisclosure.hidden = true;
  calendarDisclosure.addEventListener("toggle", () => {
    selectedDate = null;
    renderCalendar();
  });

  fetch("/api/content?type=events")
    .then(async (response) => {
      let result;
      try {
        result = await response.json();
      } catch {
        result = null;
      }
      if (!response.ok) throw new Error(result?.error || "Upcoming events are temporarily unavailable.");
      if (!Array.isArray(result)) throw new Error("The event calendar returned an unexpected response.");
      upcomingEvents = result.filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.event_date) && item.event_date >= todayKey);
      if (!upcomingEvents.length) return;
      eventSection.hidden = false;
      eventSectionLinks.forEach((link) => { link.hidden = false; });
      calendarDisclosure.hidden = false;
      eventList.hidden = false;
      renderCalendar();
    })
    .catch((error) => {
      console.error("Upcoming events could not be loaded.", error);
    });
}

const testimonialList = document.querySelector("#testimonial-list");
if (testimonialList) {
  const testimonialSection = document.querySelector("#testimonials");
  const testimonialStatus = document.querySelector("#testimonial-status");
  const partnerSection = document.querySelector("#partners");
  const clientLogos = document.querySelector("#client-logos");
  fetch("/api/content?type=testimonials")
    .then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Client stories are temporarily unavailable.");
      if (!Array.isArray(result)) throw new Error("Client stories returned an unexpected response.");
      testimonialList.replaceChildren();
      if (!result.length) {
        testimonialSection.hidden = true;
        return;
      } else {
        testimonialSection.hidden = false;
        testimonialStatus.hidden = true;
        result.forEach((item) => {
          const article = document.createElement("article");
          article.className = "testimonial-card";
          const quote = document.createElement("blockquote");
          quote.textContent = `“${item.quote}”`;
          const author = document.createElement("p");
          author.className = "testimonial-author";
          author.textContent = item.client_name;
          article.append(quote, author);
          if (item.organization) {
            const organization = document.createElement("p");
            organization.className = "testimonial-organization";
            organization.textContent = item.organization;
            article.append(organization);
          }
          testimonialList.append(article);
        });
      }
    })
    .catch((error) => {
      testimonialStatus.textContent = error instanceof Error ? error.message : "Client stories are temporarily unavailable.";
      testimonialStatus.classList.add("is-error");
    });

  fetch("/api/content?type=sponsors")
    .then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Partner logos are temporarily unavailable.");
      if (!Array.isArray(result)) throw new Error("Partner logos returned an unexpected response.");
      clientLogos.replaceChildren();
      if (!result.length) {
        clientLogos.hidden = true;
        return;
      }
      clientLogos.hidden = false;
      partnerSection.hidden = false;
      result.forEach((partner) => {
        const wrapper = partner.website_url ? document.createElement("a") : document.createElement("span");
        if (partner.website_url) {
          wrapper.href = partner.website_url;
          wrapper.target = "_blank";
          wrapper.rel = "noopener noreferrer";
          wrapper.setAttribute("aria-label", partner.name);
        }
        const logo = document.createElement("img");
        logo.src = partner.logo_url;
        logo.alt = partner.name;
        logo.width = 160;
        logo.height = 60;
        logo.loading = "lazy";
        logo.decoding = "async";
        logo.addEventListener("error", () => {
          wrapper.classList.add("client-logo-fallback");
          wrapper.textContent = partner.name;
        }, { once: true });
        wrapper.append(logo);
        clientLogos.append(wrapper);
      });
    })
    .catch(() => {
      const empty = document.createElement("p");
      empty.className = "client-logo-status";
      empty.textContent = "Partner logos are temporarily unavailable.";
      clientLogos.replaceChildren(empty);
      clientLogos.hidden = false;
      partnerSection.hidden = false;
    });
}
