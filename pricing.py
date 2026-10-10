
"""
Centralized pricing configuration for R1 Car Wash.
All prices are in Indian Rupees (INR).
"""

# Individual car services
CAR_SERVICES = {
    "Hatchback": {
        "Wash": 550,
        "Wash & Wax": 1200,
        "Interior Cleaning": 2500,
        "Exterior Polish": 4500,
        "A/C Duct Cleaning": 1000,
    },
    "Sedan/LUV": {
        "Wash": 650,
        "Wash & Wax": 1500,
        "Interior Cleaning": 3500,
        "Exterior Polish": 6500,
        "A/C Duct Cleaning": 1300,
    },
    "SUV/MUV": {
        "Wash": 750,
        "Wash & Wax": 1800,
        "Interior Cleaning": 4500,
        "Exterior Polish": 9000,
        "A/C Duct Cleaning": 1600,
    },
    "Premium Cars": {
        "Wash": 850,
        "Wash & Wax": 2000,
        "Interior Cleaning": 7000,
        "Exterior Polish": 12000,
        "A/C Duct Cleaning": 1800,
    },
}

# Car packages and their included services
CAR_PACKAGES = {
    "Hatchback": {
        "Silver": {
            "price": 400,
            "description": (
                "Exterior pre-wash, exterior foam wash, "
                "tyre/rim cleaning, arches cleaning, tyre polish"
            ),
        },
        "Gold": {
            "price": 550,
            "description": (
                "Silver package plus underbody wash, interior "
                "vacuuming, fiber polishing, dashboard polish"
            ),
        },
        "Platinum": {
            "price": 700,
            "description": (
                "Gold package plus engine degreasing, glass cleaning, "
                "Advance cleaning, car perfume, tyre pressure check"
            ),
        },
    },
    "Sedan/LUV": {
        "Silver": {
            "price": 450,
            "description": (
                "Exterior pre-wash, exterior foam wash, "
                "tyre/rim cleaning, arches cleaning, tyre polish"
            ),
        },
        "Gold": {
            "price": 650,
            "description": (
                "Silver package plus underbody wash, interior "
                "vacuuming, fiber polishing, dashboard polish"
            ),
        },
        "Platinum": {
            "price": 850,
            "description": (
                "Gold package plus engine degreasing, glass cleaning, "
                "Advance cleaning, car perfume, tyre pressure check"
            ),
        },
    },
    "SUV/MUV": {
        "Silver": {
            "price": 500,
            "description": (
                "Exterior pre-wash, exterior foam wash, "
                "tyre/rim cleaning, arches cleaning, tyre polish"
            ),
        },
        "Gold": {
            "price": 750,
            "description": (
                "Silver package plus underbody wash, interior "
                "vacuuming, fiber polishing, dashboard polish"
            ),
        },
        "Platinum": {
            "price": 950,
            "description": (
                "Gold package plus engine degreasing, glass cleaning, "
                "Advance cleaning, car perfume, tyre pressure check"
            ),
        },
    },
    "Premium Cars": {
        "Silver": {
            "price": 550,
            "description": (
                "Exterior pre-wash, exterior foam wash, "
                "tyre/rim cleaning, arches cleaning, tyre polish"
            ),
        },
        "Gold": {
            "price": 850,
            "description": (
                "Silver package plus underbody wash, interior "
                "vacuuming, fiber polishing, dashboard polish"
            ),
        },
        "Platinum": {
            "price": 1100,
            "description": (
                "Gold package plus engine degreasing, glass cleaning, "
                "Advance cleaning, car perfume, tyre pressure check"
            ),
        },
    },
}

# Official bike packages: regular price and current selling price
BIKE_PACKAGES = {
    "Basic Wash": {
        "regular_price": 150,
        "selling_price": 150,
        "description": "Foam wash",
    },
    "Standard Wash": {
        "regular_price": 200,
        "selling_price": 200,
        "description": "Wash + polish",
    },
    "Deep Wash": {
        "regular_price": 250,
        "selling_price": 250,
        "description": "Wash + polish + degreasing",
    },
    "Premium Wash": {
        "regular_price": 400,
        "selling_price": 350,
        "description": (
            "Wash + polish + degreasing + chain clean + chain lube"
        ),
    },
}
