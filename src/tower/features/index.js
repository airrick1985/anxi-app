// Installed in this order. Dock positions come from `group` and `order`, not from here.
const order = [
    'compass',
    'solar',
    'seasons',
    'weather',
    'status',
    'units',
    'outlook',
    'interior',
    'sunhours',
    'amenities',
    'floors',
    'structure',
    'routes',
    'parking',
    'measure',
    'tour',
    'free',
    'photo',
    'share',
    'ar',
    'remote',
];
const files = import.meta.glob(['./*.js', '!./index.js']);
// What features fetch when they are first used.
const later = import.meta.glob(['./interior/session.js']);
export const loadRest = () => Promise.allSettled(Object.values(later).map((load) => load()));

// Each feature is loaded by itself, so a file that cannot be read costs that feature only.
export async function loadFeatures() {
    const results = await Promise.allSettled(order.map((id) => files[`./${id}.js`]()));
    return results.flatMap(({ value, reason }, i) => {
        if (value) return value.default;
        console.error(`Feature "${order[i]}" could not be loaded`, reason);
        return [];
    });
}
