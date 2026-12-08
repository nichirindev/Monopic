const CELL_SIZE: u32 = 1024;
const MAX_AXIS: u32 = 8192;
const MAX_PIXELS: u32 = 32_000_000;

fn crop_square(width: u32, height: u32) -> Option<(u32, u32, u32)> {
    if width == 0
        || height == 0
        || width > MAX_AXIS
        || height > MAX_AXIS
        || width * height > MAX_PIXELS
    {
        return None;
    }
    let side = width.min(height);
    Some(((width - side) / 2, (height - side) / 2, side))
}

fn collage_layout(people: u32, photos_per_person: u32, frame_count: u32) -> Option<(u32, u32)> {
    if !(2..=3).contains(&people)
        || !(1..=4).contains(&photos_per_person)
        || frame_count != people * photos_per_person
    {
        return None;
    }
    Some((CELL_SIZE * people, CELL_SIZE * photos_per_person))
}

// The raw WASM boundary returns three unsigned 16-bit fields in an i64; zero is invalid.
fn pack(first: u32, second: u32, third: u32) -> u64 {
    u64::from(first) | (u64::from(second) << 16) | (u64::from(third) << 32)
}

#[no_mangle]
pub extern "C" fn geometry_crop(width: u32, height: u32) -> u64 {
    crop_square(width, height).map_or(0, |(x, y, side)| pack(x, y, side))
}

#[no_mangle]
pub extern "C" fn geometry_collage(people: u32, photos_per_person: u32, frame_count: u32) -> u64 {
    collage_layout(people, photos_per_person, frame_count)
        .map_or(0, |(width, height)| pack(width, height, CELL_SIZE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crop_uses_centered_integer_offsets() {
        assert_eq!(crop_square(11, 8), Some((1, 0, 8)));
        assert_eq!(crop_square(8, 11), Some((0, 1, 8)));
        assert_eq!(crop_square(4, 4), Some((0, 0, 4)));
        assert_eq!(crop_square(8192, 1), Some((4095, 0, 1)));
    }

    #[test]
    fn rejects_invalid_or_oversized_dimensions() {
        assert_eq!(crop_square(0, 1), None);
        assert_eq!(crop_square(u32::MAX, 1), None);
        assert_eq!(crop_square(8000, 4000), Some((2000, 0, 4000)));
        assert_eq!(crop_square(8000, 4001), None);
        assert_eq!(geometry_crop(1, 0), 0);
    }

    #[test]
    fn collage_dimensions_match_people_and_photos_per_person() {
        for people in 2..=3 {
            for photos in 1..=4 {
                assert_eq!(
                    collage_layout(people, photos, people * photos),
                    Some((1024 * people, 1024 * photos))
                );
            }
        }
        assert_eq!(geometry_collage(3, 4, 12), pack(3072, 4096, 1024));
    }

    #[test]
    fn collage_rejects_invalid_shape_and_frame_count() {
        assert_eq!(geometry_collage(1, 2, 2), 0);
        assert_eq!(geometry_collage(4, 2, 8), 0);
        assert_eq!(geometry_collage(2, 0, 0), 0);
        assert_eq!(geometry_collage(2, 5, 10), 0);
        assert_eq!(geometry_collage(3, 4, 11), 0);
        assert_eq!(geometry_collage(2, 1, 3), 0);
    }
}
