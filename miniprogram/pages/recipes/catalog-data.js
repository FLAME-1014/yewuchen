module.exports = {
  "contentVersion": "2.0.1",
  "updatedAt": "2026-12-22",
  "generatedBy": "backend/scripts/content.cjs",
  "note": "App 离线打包用。字段与 GET /recipes/{id} 一致；discoverRule、filterRule 与 ingredients 供本地按食材找菜和浏览筛选，内容源 data/recipes.json。",
  "discoverRule": {
    "match": "只按配方清单里的食材名称匹配，忽略份量与单位",
    "dedupe": "同一食材名重复出现只计一次",
    "filter": "有食材时至少命中一种才返回；无食材时返回全部",
    "sort": "食材已齐优先 → 缺少种数少 → 用时短 → 稳定 ID 字典序",
    "maxMinutes": "可选上限，只保留 timeMinutes 不大于上限的菜谱"
  },
  "filterRule": {
    "difficulty": "easy、medium、hard；可重复，同一参数内取或",
    "mealSlot": "breakfast、lunch、dinner；可重复，按菜谱适合的餐次匹配",
    "combine": "筛选先缩小候选，再按 ingredient 做已齐/缺料匹配；匹配与排序规则不受筛选影响"
  },
  "filters": {
    "difficulty": [
      "easy",
      "medium",
      "hard"
    ],
    "mealSlots": [
      "breakfast",
      "lunch",
      "dinner"
    ]
  },
  "maxServings": 12,
  "ingredients": [
    "五花肉",
    "内酯豆腐",
    "冬瓜",
    "包菜",
    "咸鸭蛋",
    "大米",
    "大葱",
    "大蒜",
    "姜",
    "姜末",
    "小米辣",
    "开水",
    "挂面",
    "排骨",
    "料酒",
    "水",
    "沙拉酱",
    "洋葱",
    "淀粉",
    "火腿",
    "玉米",
    "生姜",
    "生抽",
    "番茄",
    "白砂糖",
    "白糖",
    "盐",
    "米酒",
    "糖",
    "老抽",
    "胡萝卜",
    "腊肠",
    "花椒",
    "荷兰豆",
    "莲藕",
    "菜心",
    "菠菜",
    "葱",
    "蒜苗",
    "蒜蓉辣酱",
    "蚝油",
    "西葫芦",
    "酱油",
    "醋",
    "青椒",
    "食用油",
    "香葱",
    "香醋",
    "鲜虾",
    "鸡精",
    "鸡蛋",
    "黄油",
    "黑胡椒",
    "黑胡椒粉"
  ],
  "recipes": [
    {
      "id": "tomato-noodle",
      "name": "西红柿鸡蛋挂面",
      "category": "主食",
      "difficulty": "easy",
      "mealSlots": [
        "breakfast",
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 20,
      "ingredients": [
        {
          "name": "挂面",
          "quantity": 1,
          "unit": "把"
        },
        {
          "name": "番茄",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "鸡蛋",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "盐",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "蚝油",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "食用油",
          "quantity": 20,
          "unit": "克"
        }
      ],
      "steps": [
        "切好番茄、青椒和葱蒜，鸡蛋打散。",
        "热锅倒油，炒熟鸡蛋，盛出，锅里留底油。",
        "炒香葱白和蒜末，加入番茄、青椒炒出汁，加酱油和糖。",
        "加水至将没过番茄，煮开，倒回鸡蛋，加蚝油收汁，撒葱花，可淋香油。",
        "另烧500毫升水下挂面，煮软后分两次各加100毫升清水，煮熟捞出，与番茄鸡蛋臊子拌匀。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E8%A5%BF%E7%BA%A2%E6%9F%BF%E9%B8%A1%E8%9B%8B%E6%8C%82%E9%9D%A2/%E8%A5%BF%E7%BA%A2%E6%9F%BF%E9%B8%A1%E8%9B%8B%E6%8C%82%E9%9D%A2.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E8%A5%BF%E7%BA%A2%E6%9F%BF%E9%B8%A1%E8%9B%8B%E6%8C%82%E9%9D%A2/tomatoNoodle.jpg",
      "cover": "recipe-photos/tomato-noodle.jpg",
      "ingredientNotes": [
        "挂面一把约50–100克；鸡蛋1–2个；酱油5–8克；葱、蒜、青椒按口味；糖2克、香油5克可选。"
      ],
      "extraIngredientNames": [
        "酱油",
        "葱",
        "大蒜",
        "青椒"
      ]
    },
    {
      "id": "spinach-egg",
      "name": "菠菜炒鸡蛋",
      "category": "炒菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "菠菜",
          "quantity": 350,
          "unit": "克"
        },
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "食用油",
          "quantity": 15,
          "unit": "毫升"
        },
        {
          "name": "盐",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "水",
          "quantity": 100,
          "unit": "毫升"
        }
      ],
      "steps": [
        "菠菜去根洗净，焯水沥干，鸡蛋打散。",
        "锅里加10毫升油，中火将蛋液煎至凝固，铲成块盛出。",
        "锅内再加5毫升油，大火炒菠菜约15秒，倒回鸡蛋。",
        "加入盐和水，大火翻匀后装盘。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%8F%A0%E8%8F%9C%E7%82%92%E9%B8%A1%E8%9B%8B.jpg",
      "cover": "recipe-photos/spinach-egg.jpg"
    },
    {
      "id": "microwave-egg-custard",
      "name": "微波炉鸡蛋羹",
      "category": "蒸菜",
      "difficulty": "easy",
      "mealSlots": [
        "breakfast",
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 10,
      "ingredients": [
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "水",
          "quantity": 200,
          "unit": "毫升"
        },
        {
          "name": "盐",
          "quantity": 3,
          "unit": "克"
        }
      ],
      "steps": [
        "鸡蛋在可微波的大碗里充分打散，加水、盐搅匀，液面不超过碗的三分之二。",
        "可拌入虾皮和葱花。用可微波的盖子虚盖，留出蒸汽出口。",
        "用500瓦加热2分钟，移开盖子再加热约2分钟，至中心完全凝固；无转盘时中途转动碗以均匀加热。",
        "小心取出，按喜好淋香油和酱油。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E9%B8%A1%E8%9B%8B%E7%BE%B9/%E5%BE%AE%E6%B3%A2%E7%82%89%E9%B8%A1%E8%9B%8B%E7%BE%B9.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E9%B8%A1%E8%9B%8B%E7%BE%B9/%E5%BE%AE%E6%B3%A2%E7%82%89%E9%B8%A1%E8%9B%8B%E7%BE%B9.jpg",
      "cover": "recipe-photos/microwave-egg-custard.jpg",
      "ingredientNotes": [
        "虾皮10个、葱5克、香油1毫升和少许酱油均可选。"
      ]
    },
    {
      "id": "mapo-duck-egg",
      "name": "麻婆豆腐（咸鸭蛋版）",
      "category": "烧菜",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 40,
      "ingredients": [
        {
          "name": "内酯豆腐",
          "quantity": 1,
          "unit": "盒"
        },
        {
          "name": "咸鸭蛋",
          "quantity": 1,
          "unit": "枚"
        },
        {
          "name": "五花肉",
          "quantity": 20,
          "unit": "克"
        },
        {
          "name": "大蒜",
          "quantity": 2,
          "unit": "瓣"
        },
        {
          "name": "生姜",
          "quantity": 2,
          "unit": "片"
        },
        {
          "name": "蒜蓉辣酱",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "花椒",
          "quantity": 20,
          "unit": "颗"
        },
        {
          "name": "盐",
          "quantity": 3,
          "unit": "克"
        },
        {
          "name": "酱油",
          "quantity": 10,
          "unit": "克"
        }
      ],
      "steps": [
        "姜蒜切末，小米辣切圈。五花肉切末，用一半盐和酱油拌匀。",
        "咸鸭蛋去黄，只取蛋白切碎。豆腐切成约3厘米的块。",
        "热油后转小火，炒香姜蒜、花椒、辣椒、鸭蛋白与辣酱。",
        "加肉末，中火炒散至变色。下豆腐，撒余下的盐和酱油。",
        "从锅边倒开水至没过豆腐，大火烧开后转中火约10分钟。汤汁剩约五分之一、豆腐入味时出锅。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。人份按整锅分食估算。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E9%BA%BB%E5%A9%86%E8%B1%86%E8%85%90/%E9%BA%BB%E5%A9%86%E8%B1%86%E8%85%90.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E9%BA%BB%E5%A9%86%E8%B1%86%E8%85%90/1.jpeg",
      "cover": "recipe-photos/mapo-duck-egg.jpg",
      "ingredientNotes": [
        "五花肉20–30克；油10–15毫升；小米辣最多5根，可不加；开水没过豆腐。"
      ],
      "extraIngredientNames": [
        "食用油",
        "水"
      ]
    },
    {
      "id": "onion-egg",
      "name": "洋葱炒鸡蛋",
      "category": "炒菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 5,
      "ingredients": [
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "洋葱",
          "quantity": 50,
          "unit": "克"
        },
        {
          "name": "食用油",
          "quantity": 50,
          "unit": "毫升"
        },
        {
          "name": "盐",
          "quantity": 2,
          "unit": "克"
        },
        {
          "name": "葱",
          "quantity": 0.5,
          "unit": "根"
        },
        {
          "name": "料酒",
          "quantity": 2,
          "unit": "毫升"
        }
      ],
      "steps": [
        "洋葱切薄片，和鸡蛋、盐一起搅拌约1分钟。",
        "热油锅倒入蛋液，一面煎30–45秒后翻面，再翻炒2–3分钟至蛋熟。",
        "沿锅边烹入料酒，装盘撒葱花。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%B4%8B%E8%91%B1%E7%82%92%E9%B8%A1%E8%9B%8B/%E6%B4%8B%E8%91%B1%E7%82%92%E9%B8%A1%E8%9B%8B.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%B4%8B%E8%91%B1%E7%82%92%E9%B8%A1%E8%9B%8B/1.jpeg",
      "cover": "recipe-photos/onion-egg.jpg"
    },
    {
      "id": "zucchini-egg",
      "name": "西葫芦炒鸡蛋",
      "category": "炒菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 2,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "西葫芦",
          "quantity": 500,
          "unit": "克"
        },
        {
          "name": "鸡蛋",
          "quantity": 3,
          "unit": "个"
        },
        {
          "name": "盐",
          "quantity": 6,
          "unit": "克"
        }
      ],
      "steps": [
        "西葫芦洗净切菱形块，番茄切小块，鸡蛋打散。",
        "热锅放一半油，鸡蛋炒至凝固，铲碎盛出。",
        "加余油炒软番茄，倒入西葫芦和盐翻匀，小火焖4–5分钟。",
        "倒回鸡蛋，中火翻炒约15秒，盛盘。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B/%E8%A5%BF%E8%91%AB%E8%8A%A6%E7%82%92%E9%B8%A1%E8%9B%8B.jpeg",
      "cover": "recipe-photos/zucchini-egg.jpg",
      "ingredientNotes": [
        "食用油10–20毫升，分两次用；番茄100克，可选。"
      ],
      "extraIngredientNames": [
        "食用油"
      ]
    },
    {
      "id": "braised-melon",
      "name": "红烧冬瓜",
      "category": "烧菜",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 25,
      "ingredients": [
        {
          "name": "冬瓜",
          "quantity": 300,
          "unit": "克"
        },
        {
          "name": "食用油",
          "quantity": 50,
          "unit": "毫升"
        },
        {
          "name": "料酒",
          "quantity": 2,
          "unit": "毫升"
        },
        {
          "name": "淀粉",
          "quantity": 10,
          "unit": "克"
        },
        {
          "name": "生抽",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "老抽",
          "quantity": 15,
          "unit": "毫升"
        },
        {
          "name": "鸡精",
          "quantity": 3,
          "unit": "克"
        },
        {
          "name": "香葱",
          "quantity": 0.5,
          "unit": "根"
        },
        {
          "name": "姜末",
          "quantity": 1,
          "unit": "粒"
        },
        {
          "name": "蚝油",
          "quantity": 15,
          "unit": "毫升"
        }
      ],
      "steps": [
        "冬瓜去皮切成不超过2厘米的块。热油煎约2分钟至表面泛金黄，盛出。",
        "用余油炒香姜末、生抽、蚝油，倒回冬瓜翻炒半分钟。",
        "加开水没过冬瓜，煮10分钟。加老抽继续烧到筷子能轻松插入。",
        "加鸡精、料酒和葱，翻炒半分钟后盛出冬瓜。",
        "剩下的汤汁用水淀粉勾芡，煮开浇在冬瓜上。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%BA%A2%E7%83%A7%E5%86%AC%E7%93%9C/%E7%BA%A2%E7%83%A7%E5%86%AC%E7%93%9C.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%BA%A2%E7%83%A7%E5%86%AC%E7%93%9C/2.jpeg",
      "cover": "recipe-photos/braised-melon.jpg",
      "ingredientNotes": [
        "开水没过冬瓜，另用少量水调开淀粉。"
      ],
      "extraIngredientNames": [
        "水"
      ]
    },
    {
      "id": "snow-peas-sausage",
      "name": "荷兰豆炒腊肠",
      "category": "炒菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "荷兰豆",
          "quantity": 50,
          "unit": "个"
        },
        {
          "name": "腊肠",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "食用油",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "生抽",
          "quantity": 10,
          "unit": "毫升"
        }
      ],
      "steps": [
        "荷兰豆摘蒂洗净。生腊肠先蒸熟，熟腊肠切片。",
        "荷兰豆焯水约45秒，捞出过凉水。",
        "热油下腊肠，小火慢炒至边缘微卷。",
        "放荷兰豆，转中大火翻炒，加生抽继续炒至熟透。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E8%8D%B7%E5%85%B0%E8%B1%86%E7%82%92%E8%85%8A%E8%82%A0/%E8%8D%B7%E5%85%B0%E8%B1%86%E7%82%92%E8%85%8A%E8%82%A0.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/meat_dish/%E8%8D%B7%E5%85%B0%E8%B1%86%E7%82%92%E8%85%8A%E8%82%A0/1.png",
      "cover": "recipe-photos/snow-peas-sausage.jpg",
      "ingredientNotes": [
        "原方荷兰豆和腊肠用量均为约数。"
      ]
    },
    {
      "id": "butter-shrimp",
      "name": "黄油煎虾",
      "category": "海鲜",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 60,
      "ingredients": [
        {
          "name": "鲜虾",
          "quantity": 300,
          "unit": "克"
        },
        {
          "name": "黄油",
          "quantity": 7,
          "unit": "克"
        },
        {
          "name": "食用油",
          "quantity": 45,
          "unit": "毫升"
        },
        {
          "name": "生抽",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "米酒",
          "quantity": 5,
          "unit": "毫升"
        },
        {
          "name": "白糖",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "盐",
          "quantity": 2.5,
          "unit": "毫升"
        }
      ],
      "steps": [
        "鲜虾去头、去虾线，沿背剪开，沥干水。",
        "生抽、米酒、糖和盐拌成酱汁。",
        "锅内倒油，中大火烧热。放虾，磨入黑胡椒翻炒。",
        "虾变色后加入黄油，融化后倒酱汁炒匀，待虾肉熟透，大火收汁装盘。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/aquatic/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/aquatic/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE/%E9%BB%84%E6%B2%B9%E7%85%8E%E8%99%BE.jpg",
      "cover": "recipe-photos/butter-shrimp.jpg",
      "ingredientNotes": [
        "现磨黑胡椒约15毫升。"
      ],
      "extraIngredientNames": [
        "黑胡椒"
      ]
    },
    {
      "id": "sweet-tomato",
      "name": "糖拌西红柿",
      "category": "凉菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 2,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "番茄",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "白砂糖",
          "quantity": 20,
          "unit": "克"
        }
      ],
      "steps": [
        "番茄表皮划十字，用开水烫约30秒，待皮卷起后去皮。",
        "去蒂，沿纹路切瓣。",
        "盘中铺一层番茄撒一层糖，重复至用完，冷藏10分钟食用。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%B3%96%E6%8B%8C%E8%A5%BF%E7%BA%A2%E6%9F%BF/%E7%B3%96%E6%8B%8C%E8%A5%BF%E7%BA%A2%E6%9F%BF.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%B3%96%E6%8B%8C%E8%A5%BF%E7%BA%A2%E6%9F%BF/%E7%81%AB%E5%B1%B1%E9%A3%98%E9%9B%AA.jpg",
      "cover": "recipe-photos/sweet-tomato.jpg",
      "ingredientNotes": [
        "每个番茄约100克。"
      ]
    },
    {
      "id": "pepper-lotus",
      "name": "小炒藕丁",
      "category": "炒菜",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 2,
      "timeMinutes": 20,
      "ingredients": [
        {
          "name": "大葱",
          "quantity": 1,
          "unit": "段"
        },
        {
          "name": "莲藕",
          "quantity": 1,
          "unit": "段"
        },
        {
          "name": "生抽",
          "quantity": 30,
          "unit": "毫升"
        },
        {
          "name": "老抽",
          "quantity": 15,
          "unit": "毫升"
        },
        {
          "name": "蚝油",
          "quantity": 15,
          "unit": "毫升"
        }
      ],
      "steps": [
        "葱和小米辣切段，藕去皮切成不超过3厘米的丁，泡水防止变色。",
        "烧开约500毫升水，藕丁焯2分钟捞出。",
        "热油爆香葱和小米辣，倒入藕丁大火翻炒。",
        "加入生抽、老抽、蚝油，继续翻炒约2分钟出锅。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81/%E5%B0%8F%E7%82%92%E8%97%95%E4%B8%81.jpg",
      "cover": "recipe-photos/pepper-lotus.jpg",
      "ingredientNotes": [
        "小米辣1–2根；食用油10–15毫升。"
      ],
      "extraIngredientNames": [
        "小米辣",
        "食用油"
      ]
    },
    {
      "id": "blanched-choy",
      "name": "白灼菜心",
      "category": "蔬菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 2,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "菜心",
          "quantity": 250,
          "unit": "克"
        },
        {
          "name": "食用油",
          "quantity": 10,
          "unit": "克"
        },
        {
          "name": "生抽",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "蚝油",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "盐",
          "quantity": 5,
          "unit": "克"
        },
        {
          "name": "糖",
          "quantity": 3,
          "unit": "克"
        }
      ],
      "steps": [
        "菜心洗净，修去老根，蒜切末，小米辣切碎。",
        "生抽、蚝油、糖和清水调成汁。",
        "水加盐和油烧开，菜心根部先烫1分钟，再整棵放入烫约1分钟，捞出摆盘。",
        "小锅煮开料汁，放蒜末、姜丝、小米辣，略收浓后浇在菜心上。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83/%E7%99%BD%E7%81%BC%E8%8F%9C%E5%BF%83.jpg",
      "cover": "recipe-photos/blanched-choy.jpg",
      "ingredientNotes": [
        "蒜4–5瓣、小米辣1–2根、少许姜丝；焯菜用水500毫升，料汁加水约100克。"
      ],
      "extraIngredientNames": [
        "大蒜",
        "小米辣",
        "姜",
        "水"
      ]
    },
    {
      "id": "ham-onigiri",
      "name": "火腿饭团",
      "category": "主食",
      "difficulty": "hard",
      "mealSlots": [
        "breakfast",
        "lunch",
        "dinner"
      ],
      "servings": 2,
      "timeMinutes": 60,
      "ingredients": [
        {
          "name": "大米",
          "quantity": 125,
          "unit": "克"
        },
        {
          "name": "水",
          "quantity": 90,
          "unit": "毫升"
        },
        {
          "name": "火腿",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "沙拉酱",
          "quantity": 20,
          "unit": "克"
        }
      ],
      "steps": [
        "米加水用电饭锅煮成米饭。",
        "可选的青豆和玉米粒加水没过，煮沸至少2分钟至熟，沥水。",
        "火腿切约1厘米小丁，用油炒至上色。",
        "米饭趁温加入火腿、配菜、海苔碎和沙拉酱，拌匀捏成团。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E7%81%AB%E8%85%BF%E9%A5%AD%E5%9B%A2/%E7%81%AB%E8%85%BF%E9%A5%AD%E5%9B%A2.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/staple/%E7%81%AB%E8%85%BF%E9%A5%AD%E5%9B%A2/%E9%A5%AD%E5%9B%A2.png",
      "cover": "recipe-photos/ham-onigiri.jpg",
      "ingredientNotes": [
        "青豆30克、玉米粒30克、海苔碎10克可选；食用油10–15毫升。"
      ],
      "extraIngredientNames": [
        "食用油"
      ]
    },
    {
      "id": "corn-ribs-soup",
      "name": "玉米排骨汤",
      "category": "汤",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 3,
      "timeMinutes": 90,
      "ingredients": [
        {
          "name": "玉米",
          "quantity": 1,
          "unit": "根"
        },
        {
          "name": "胡萝卜",
          "quantity": 1,
          "unit": "根"
        },
        {
          "name": "排骨",
          "quantity": 500,
          "unit": "克"
        },
        {
          "name": "香葱",
          "quantity": 1,
          "unit": "根"
        },
        {
          "name": "食用油",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "黑胡椒粉",
          "quantity": 4,
          "unit": "克"
        },
        {
          "name": "料酒",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "醋",
          "quantity": 10,
          "unit": "毫升"
        },
        {
          "name": "开水",
          "quantity": 1000,
          "unit": "毫升"
        }
      ],
      "steps": [
        "玉米切段，胡萝卜切滚刀块，姜切片，大葱切段。",
        "排骨切块，冷水下锅，加大葱、姜和料酒，大火烧开，撇沫后捞出。",
        "姜片和排骨入油锅煸至微黄，烹醋再炒1分钟。",
        "加足开水，煮开后下玉米和胡椒粉，加盖小火炖20分钟。",
        "下胡萝卜再炖40分钟，出锅前三分钟加盐，盛出撒葱花。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。人份按整锅分食估算。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/soup/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/soup/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4/%E7%8E%89%E7%B1%B3%E6%8E%92%E9%AA%A8%E6%B1%A4.jpeg",
      "cover": "recipe-photos/corn-ribs-soup.jpg",
      "ingredientNotes": [
        "排骨500–800克；大葱小半根、姜数片；盐10–15克，按汤量调节。"
      ],
      "extraIngredientNames": [
        "大葱",
        "姜",
        "盐"
      ]
    },
    {
      "id": "shredded-cabbage",
      "name": "手撕包菜",
      "category": "炒菜",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 2,
      "timeMinutes": 20,
      "ingredients": [
        {
          "name": "包菜",
          "quantity": 1,
          "unit": "颗"
        },
        {
          "name": "五花肉",
          "quantity": 200,
          "unit": "克"
        },
        {
          "name": "小米辣",
          "quantity": 2,
          "unit": "根"
        },
        {
          "name": "食用油",
          "quantity": 60,
          "unit": "毫升"
        },
        {
          "name": "料酒",
          "quantity": 5,
          "unit": "毫升"
        },
        {
          "name": "生抽",
          "quantity": 5,
          "unit": "毫升"
        },
        {
          "name": "香醋",
          "quantity": 5,
          "unit": "毫升"
        },
        {
          "name": "鸡精",
          "quantity": 2,
          "unit": "克"
        },
        {
          "name": "姜",
          "quantity": 2,
          "unit": "片"
        },
        {
          "name": "大蒜",
          "quantity": 2,
          "unit": "瓣"
        },
        {
          "name": "蒜苗",
          "quantity": 0.5,
          "unit": "根"
        },
        {
          "name": "盐",
          "quantity": 5,
          "unit": "克"
        }
      ],
      "steps": [
        "包菜去硬芯撕开，用2克盐清洗后沥干。姜蒜、辣椒、蒜苗切好，五花肉切薄片。",
        "锅中倒一半油，大火炒包菜1分钟，加剩下的盐，继续炒至稍软，盛出。",
        "加余油炒五花肉，再放姜、蒜、辣椒和蒜苗炒香。",
        "倒回包菜，加香醋、生抽、料酒、鸡精，大火炒匀，肉熟透后盛出。"
      ],
      "source": "HowToCook 社区 · 配方整理及原文成品图；用时为估计值。人份按整锅分食估算。",
      "sourceUrl": "https://github.com/Anduin2017/HowToCook/blob/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%89%8B%E6%92%95%E5%8C%85%E8%8F%9C/%E6%89%8B%E6%92%95%E5%8C%85%E8%8F%9C.md",
      "imageUrl": "https://raw.githubusercontent.com/Anduin2017/HowToCook/58c1b9af7900a9489c340bca39ef94a9a62314b1/dishes/vegetable_dish/%E6%89%8B%E6%92%95%E5%8C%85%E8%8F%9C/4.jpeg",
      "cover": "recipe-photos/shredded-cabbage.jpg"
    }
  ],
  "legacyRecipes": [
    {
      "id": "tomato-egg",
      "name": "番茄炒蛋",
      "category": "炒菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 10,
      "ingredients": [
        {
          "name": "番茄",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        }
      ],
      "steps": [
        "番茄切滚刀块，鸡蛋打散加一小撮盐。",
        "热锅下油，倒入蛋液炒到刚凝固就盛出。",
        "用余油下番茄炒软出汁，倒回鸡蛋翻匀。",
        "加盐调味，出锅装盘。"
      ],
      "source": "首轮交付数据（2026-12-07），食材与数量保持不变"
    },
    {
      "id": "tomato-tofu-soup",
      "name": "番茄豆腐汤",
      "category": "汤",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "番茄",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "豆腐",
          "quantity": 1,
          "unit": "块"
        }
      ],
      "steps": [
        "番茄切块，豆腐切小方块。",
        "少油把番茄炒出红汤，加两碗水烧开。",
        "下豆腐小火煮 5 分钟。",
        "加盐调味，喜欢的话撒一点葱花。"
      ],
      "source": "首轮交付数据（2026-12-07），食材与数量保持不变"
    },
    {
      "id": "garlic-greens",
      "name": "蒜蓉青菜",
      "category": "素菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 8,
      "ingredients": [
        {
          "name": "上海青",
          "quantity": 300,
          "unit": "克"
        },
        {
          "name": "大蒜",
          "quantity": 2,
          "unit": "瓣"
        }
      ],
      "steps": [
        "青菜洗净沥干，大蒜拍碎切末。",
        "热锅下油，小火把蒜末爆香。",
        "转大火下青菜快炒到断生。",
        "加盐翻匀，立刻出锅。"
      ],
      "source": "本线原创整理（2026-12-07），家常做法"
    },
    {
      "id": "egg-fried-rice",
      "name": "蛋炒饭",
      "category": "主食",
      "difficulty": "easy",
      "mealSlots": [
        "breakfast",
        "lunch"
      ],
      "servings": 1,
      "timeMinutes": 12,
      "ingredients": [
        {
          "name": "米饭",
          "quantity": 1,
          "unit": "碗"
        },
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "小葱",
          "quantity": 1,
          "unit": "根"
        }
      ],
      "steps": [
        "鸡蛋打散，小葱切葱花，米饭提前拨松。",
        "热油倒入蛋液，半凝固时下米饭。",
        "中火把米饭炒散，颗粒分明。",
        "加盐、撒葱花，翻匀出锅。"
      ],
      "source": "本线原创整理（2026-12-07），家常做法"
    },
    {
      "id": "steamed-egg",
      "name": "蒸水蛋",
      "category": "蒸菜",
      "difficulty": "medium",
      "mealSlots": [
        "breakfast",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "小葱",
          "quantity": 1,
          "unit": "根"
        }
      ],
      "steps": [
        "鸡蛋打散，加约 1.5 倍温水搅匀。",
        "过筛滤掉泡沫，盖一层保鲜膜或盘子。",
        "水开后中小火蒸 8 分钟。",
        "出锅淋一点生抽，撒葱花。"
      ],
      "source": "本线原创整理（2026-12-07），家常做法"
    },
    {
      "id": "cucumber-salad",
      "name": "拍黄瓜",
      "category": "凉菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 10,
      "ingredients": [
        {
          "name": "黄瓜",
          "quantity": 1,
          "unit": "根"
        },
        {
          "name": "大蒜",
          "quantity": 2,
          "unit": "瓣"
        }
      ],
      "steps": [
        "黄瓜拍裂切段，大蒜切末。",
        "加盐抓匀腌 3 分钟，倒掉渗出的水。",
        "加蒜末、生抽、少许醋和香油拌匀。",
        "冷藏 5 分钟更脆。"
      ],
      "source": "本线原创整理（2026-12-07），家常做法"
    },
    {
      "id": "potato-shreds",
      "name": "清炒土豆丝",
      "category": "素菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 10,
      "ingredients": [
        {
          "name": "土豆",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "青椒",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "大蒜",
          "quantity": 2,
          "unit": "瓣"
        }
      ],
      "steps": [
        "土豆去皮切细丝，清水冲两遍去淀粉。",
        "青椒切丝，大蒜切末。",
        "热油爆香蒜末，下土豆丝大火快炒。",
        "加青椒丝、盐和一点醋，炒匀出锅。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "mushroom-greens",
      "name": "香菇油菜",
      "category": "素菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 12,
      "ingredients": [
        {
          "name": "香菇",
          "quantity": 4,
          "unit": "朵"
        },
        {
          "name": "上海青",
          "quantity": 200,
          "unit": "克"
        },
        {
          "name": "大蒜",
          "quantity": 1,
          "unit": "瓣"
        }
      ],
      "steps": [
        "香菇切片，油菜洗净，大蒜切末。",
        "少油炒香蒜末和香菇。",
        "下油菜大火炒软。",
        "加盐和一点生抽，出锅。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "tofu-braise",
      "name": "家常豆腐",
      "category": "家常菜",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 18,
      "ingredients": [
        {
          "name": "豆腐",
          "quantity": 1,
          "unit": "块"
        },
        {
          "name": "青椒",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "胡萝卜",
          "quantity": 1,
          "unit": "根"
        }
      ],
      "steps": [
        "豆腐切厚片，青椒和胡萝卜切片。",
        "平底锅少油把豆腐两面煎黄。",
        "下青椒、胡萝卜翻炒。",
        "加生抽和少量水焖 3 分钟，收汁出锅。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "chicken-mushroom",
      "name": "香菇鸡丁",
      "category": "肉类",
      "difficulty": "hard",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 20,
      "ingredients": [
        {
          "name": "鸡胸肉",
          "quantity": 1,
          "unit": "块"
        },
        {
          "name": "香菇",
          "quantity": 3,
          "unit": "朵"
        },
        {
          "name": "青椒",
          "quantity": 1,
          "unit": "个"
        }
      ],
      "steps": [
        "鸡胸肉切丁，用生抽和淀粉抓匀。",
        "香菇、青椒切丁。",
        "热油滑炒鸡丁到变色盛出。",
        "下香菇青椒炒香，倒回鸡丁翻匀调味。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "pork-pepper",
      "name": "青椒肉丝",
      "category": "肉类",
      "difficulty": "medium",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 18,
      "ingredients": [
        {
          "name": "猪里脊",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "青椒",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "大蒜",
          "quantity": 2,
          "unit": "瓣"
        }
      ],
      "steps": [
        "里脊切丝，加生抽、淀粉抓匀腌 5 分钟。",
        "青椒切丝，大蒜切末。",
        "热油滑散肉丝盛出。",
        "下蒜末、青椒炒香，倒回肉丝加盐翻匀。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "beef-noodle",
      "name": "番茄牛肉面",
      "category": "主食",
      "difficulty": "hard",
      "mealSlots": [
        "breakfast",
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 25,
      "ingredients": [
        {
          "name": "面条",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "番茄",
          "quantity": 1,
          "unit": "个"
        },
        {
          "name": "牛肉片",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "小葱",
          "quantity": 1,
          "unit": "根"
        }
      ],
      "steps": [
        "番茄切块，小葱切花。",
        "热油炒番茄出汁，加水烧开。",
        "下牛肉片煮到变色，再下面条煮熟。",
        "加盐调味，撒葱花。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "shrimp-egg",
      "name": "虾仁蒸蛋",
      "category": "蒸菜",
      "difficulty": "medium",
      "mealSlots": [
        "breakfast",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 15,
      "ingredients": [
        {
          "name": "鸡蛋",
          "quantity": 2,
          "unit": "个"
        },
        {
          "name": "虾仁",
          "quantity": 50,
          "unit": "克"
        },
        {
          "name": "小葱",
          "quantity": 1,
          "unit": "根"
        }
      ],
      "steps": [
        "鸡蛋打散加 1.5 倍温水过筛。",
        "虾仁焯水后放在蛋液上。",
        "盖盘中小火蒸 8 分钟。",
        "淋生抽、撒葱花。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    },
    {
      "id": "corn-peas",
      "name": "玉米炒豌豆",
      "category": "素菜",
      "difficulty": "easy",
      "mealSlots": [
        "lunch",
        "dinner"
      ],
      "servings": 1,
      "timeMinutes": 12,
      "ingredients": [
        {
          "name": "玉米粒",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "豌豆",
          "quantity": 100,
          "unit": "克"
        },
        {
          "name": "胡萝卜",
          "quantity": 1,
          "unit": "根"
        }
      ],
      "steps": [
        "玉米粒、豌豆冲净，胡萝卜切小丁。",
        "水开把三样焯 1 分钟捞出。",
        "热油下锅大火翻炒。",
        "加盐炒匀出锅。"
      ],
      "source": "本线原创整理（2026-12-08），家常做法"
    }
  ]
}
