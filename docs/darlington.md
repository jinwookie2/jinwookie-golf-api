# Darlington Golf Course

The playable layout uses the [GolfTraxx scorecard](https://golftraxx.com/scorecard?course_name=Darlington+Golf+Course&zipcode=07430&static=true).
The four sets of tees total 6,809, 6,310, 5,697 and 5,228 yards. The county
printed card was unavailable for comparison. The course seed omits maps.

## Draft map coverage

The unseeded draft in prisma/data/nj/bergen/darlington-geometry.json contains
18 numbered paths, 52 uncolored tee areas and 17 mapped green outlines.
Coordinates are [longitude, latitude]. Tee areas are grouped by nearest path
start for review. Hazard and fairway polygons are nearby features and can
appear on multiple holes. No tee colors or scorecard values are inferred.

Hole 14 ends at a mapped pin, but has no mapped green polygon. Both green
and outline are null. Verify the boundary before deriving its center.
Before publishing maps, check the county scorecard,
assign tee points by color and verify hole order and tee groupings.

Source: [Darlington, OSM relation 10889403](https://www.openstreetmap.org/relation/10889403).
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
