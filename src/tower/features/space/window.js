// How far away a building must stand to fill the part of the screen that is free of controls.
//   dist(width, height): how far away that many metres just fit in
export function windowOf({ stage, view }, fov) {
    const { width, height, fit } = view.room;
    // The camera itself steps back by `fit` and looks at the middle of that part, see core/view.js.
    const pixel = (2 * Math.tan((fov * Math.PI) / 360) * fit) / stage.size.height;
    return { dist: (wide, high) => Math.max(high / height, wide / width) / pixel };
}
