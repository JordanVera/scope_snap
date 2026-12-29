export type JobAddress = {
  line1: string;
  city: string;
  region: string;
  postalCode: string;
};

export type JobFix = {
  address: JobAddress | null;
  latitude: string | null;
  longitude: string | null;
  status: "ready" | "unavailable" | "denied";
};

export type GeocodePlace = {
  streetNumber?: string | null;
  street?: string | null;
  name?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
};

const pendingLabel = "Address pending";
const placeholderAddress = "Address to be added";
const locationTimeoutMs = 8_000;

function clean(value: string | null | undefined): string {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

export function emptyJobAddress(): JobAddress {
  return { line1: "", city: "", region: "", postalCode: "" };
}

export function jobAddressIsReal(address: JobAddress | null | undefined): boolean {
  if (!address) return false;
  const line1 = clean(address.line1);
  if (line1 && line1 !== placeholderAddress && line1 !== pendingLabel) {
    return true;
  }
  return Boolean(clean(address.city) || clean(address.region) || clean(address.postalCode));
}

export function formatJobAddress(address: Partial<JobAddress> | null | undefined): string {
  if (!address) return "";
  return [address.line1, address.city, address.region, address.postalCode]
    .map((part) => clean(part))
    .filter((part) => part && part !== placeholderAddress && part !== pendingLabel)
    .join(", ");
}

export function jobAddressFromGeocode(place: GeocodePlace | null | undefined): JobAddress | null {
  if (!place) return null;
  const street = [clean(place.streetNumber), clean(place.street)].filter(Boolean).join(" ");
  const address: JobAddress = {
    line1: street || clean(place.name),
    city: clean(place.city),
    region: clean(place.region),
    postalCode: clean(place.postalCode),
  };
  return jobAddressIsReal(address) ? address : null;
}

export function jobDisplayName(
  propertyName: string | null | undefined,
  projectName: string | null | undefined,
): string {
  const property = clean(propertyName);
  if (
    property &&
    property !== pendingLabel &&
    property !== placeholderAddress &&
    property !== "To be added"
  ) {
    return property;
  }
  const project = clean(projectName);
  if (project && project !== pendingLabel && project !== "To be added") {
    return project;
  }
  return pendingLabel;
}

export function addressPendingLabel(): string {
  return pendingLabel;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function loadLocation() {
  const { requireOptionalNativeModule } = await import("expo");
  if (!requireOptionalNativeModule("ExpoLocation")) {
    return null;
  }
  return import("expo-location");
}

/** Reads the current job address. Failure never throws; capture can still start. */
export async function readCurrentJobFix(): Promise<JobFix> {
  const unavailable: JobFix = {
    address: null,
    latitude: null,
    longitude: null,
    status: "unavailable",
  };
  try {
    const Location = await loadLocation();
    if (!Location) return unavailable;
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      return { ...unavailable, status: "denied" };
    }
    const position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      locationTimeoutMs,
    );
    const latitude = String(position.coords.latitude);
    const longitude = String(position.coords.longitude);
    try {
      const places = await withTimeout(
        Location.reverseGeocodeAsync({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }),
        locationTimeoutMs,
      );
      return {
        address: jobAddressFromGeocode(places[0]),
        latitude,
        longitude,
        status: "ready",
      };
    } catch {
      return { address: null, latitude, longitude, status: "ready" };
    }
  } catch {
    return unavailable;
  }
}

export async function reverseGeocodeFix(
  latitude: string,
  longitude: string,
): Promise<JobAddress | null> {
  try {
    const Location = await loadLocation();
    if (!Location) return null;
    const places = await withTimeout(
      Location.reverseGeocodeAsync({
        latitude: Number(latitude),
        longitude: Number(longitude),
      }),
      locationTimeoutMs,
    );
    return jobAddressFromGeocode(places[0]);
  } catch {
    return null;
  }
}
